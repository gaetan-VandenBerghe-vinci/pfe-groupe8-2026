use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{Duration, NaiveDate};
use sqlx::{FromRow, Postgres, Transaction};

use crate::{
    auth::authenticated_client_id,
    models::abonnement::{
        ActiviteCatalogue, FormuleAbonnement, SouscrireAbonnementDemoRequest,
        SouscrireAbonnementDemoResponse,
    },
    services::paiements::{PaiementErreur, date_locale},
    state::AppState,
};

#[derive(FromRow)]
struct LigneCatalogue {
    type_sport_id: i32,
    code: String,
    nom: String,
    abonnement_id: i32,
    nombre_seance: i32,
    prix_centimes: i32,
    duree_jours: i32,
}

pub async fn lister_catalogue(
    State(state): State<AppState>,
) -> Result<Json<Vec<ActiviteCatalogue>>, PaiementErreur> {
    let lignes = sqlx::query_as::<_, LigneCatalogue>(
        "SELECT ts.type_sport_id,
                ts.code,
                ts.nom,
                a.abonnement_id,
                a.nombre_seance,
                (a.prix * 100)::INTEGER AS prix_centimes,
                a.duree AS duree_jours
         FROM abonnements AS a
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         ORDER BY ts.nom, a.nombre_seance, a.duree, a.abonnement_id",
    )
    .fetch_all(&state.db)
    .await?;

    let mut activites: Vec<ActiviteCatalogue> = Vec::new();
    let mut derniere_activite_id = None;
    for ligne in lignes {
        if derniere_activite_id != Some(ligne.type_sport_id) {
            activites.push(ActiviteCatalogue {
                code: ligne.code,
                nom: ligne.nom,
                formules: Vec::new(),
            });
            derniere_activite_id = Some(ligne.type_sport_id);
        }

        if let Some(activite) = activites.last_mut() {
            activite.formules.push(FormuleAbonnement {
                abonnement_id: ligne.abonnement_id,
                nombre_seance: ligne.nombre_seance,
                prix_centimes: ligne.prix_centimes,
                duree_jours: ligne.duree_jours,
            });
        }
    }

    Ok(Json(activites))
}

fn prix_catalogue_euros(code_sport: &str, nombre_seance: i32, duree_jours: i32) -> Option<f64> {
    match (code_sport, nombre_seance, duree_jours) {
        ("aquabike", 10, 105) => Some(140.0),
        ("aquabike", 10, 42) => Some(110.0),
        ("aquabike", 20, 175) => Some(260.0),
        ("aquabike", 40, 365) => Some(440.0),
        ("aquapower", 10, 105) => Some(120.0),
        ("aquapower", 10, 42) => Some(105.0),
        ("aquapower", 20, 175) => Some(230.0),
        ("aquapower", 40, 365) => Some(430.0),
        ("aquagym", 10, 105) => Some(105.0),
        ("aquagym", 20, 175) => Some(200.0),
        ("aquagym", 40, 365) => Some(380.0),
        _ => None,
    }
}

async fn activer_abonnement_pour_sport(
    transaction: &mut Transaction<'_, Postgres>,
    client_id: i32,
    code_sport: &str,
    nombre_seance_catalogue: i32,
    nombre_seance_credit: i32,
    duree_jours: i32,
    aujourd_hui: NaiveDate,
) -> Result<(NaiveDate, NaiveDate), PaiementErreur> {
    let prix_euros = prix_catalogue_euros(code_sport, nombre_seance_catalogue, duree_jours)
        .ok_or(PaiementErreur::FormuleIntrouvable)?;

    let type_sport_id = sqlx::query_scalar::<_, i32>(
        "SELECT type_sport_id FROM type_sports WHERE LOWER(code) = $1",
    )
    .bind(code_sport)
    .fetch_optional(&mut **transaction)
    .await?
    .ok_or(PaiementErreur::FormuleIntrouvable)?;

    let abonnement_id = match sqlx::query_scalar::<_, i32>(
        "SELECT abonnement_id
         FROM abonnements
         WHERE type_sport_id = $1
           AND nombre_seance = $2
           AND duree = $3",
    )
    .bind(type_sport_id)
    .bind(nombre_seance_catalogue)
    .bind(duree_jours)
    .fetch_optional(&mut **transaction)
    .await?
    {
        Some(id) => id,
        None => {
            sqlx::query_scalar::<_, i32>(
                "INSERT INTO abonnements (nombre_seance, prix, duree, type_sport_id)
                 VALUES ($1, $2::NUMERIC(10, 2), $3, $4)
                 RETURNING abonnement_id",
            )
            .bind(nombre_seance_catalogue)
            .bind(prix_euros)
            .bind(duree_jours)
            .bind(type_sport_id)
            .fetch_one(&mut **transaction)
            .await?
        }
    };

    let date_fin_active = sqlx::query_scalar::<_, Option<NaiveDate>>(
        "SELECT MAX(ac.date_fin)
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         WHERE ac.client_id = $1
           AND a.type_sport_id = $2
           AND ac.statut = 'ACTIF'
           AND ac.nb_seance_restante > 0
           AND ac.date_fin >= $3",
    )
    .bind(client_id)
    .bind(type_sport_id)
    .bind(aujourd_hui)
    .fetch_one(&mut **transaction)
    .await?;

    let date_debut = date_fin_active
        .map(|date_fin| date_fin + Duration::days(1))
        .unwrap_or(aujourd_hui);
    let date_fin = date_debut + Duration::days(i64::from(duree_jours));

    sqlx::query(
        "INSERT INTO abonnement_clients (
             client_id, abo_id, date_debut, date_fin, nb_seance_restante, statut
         )
         VALUES ($1, $2, $3, $4, $5, 'ACTIF')",
    )
    .bind(client_id)
    .bind(abonnement_id)
    .bind(date_debut)
    .bind(date_fin)
    .bind(nombre_seance_credit)
    .execute(&mut **transaction)
    .await?;

    Ok((date_debut, date_fin))
}

pub async fn souscrire_abonnement_demo(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<SouscrireAbonnementDemoRequest>,
) -> Result<(StatusCode, Json<SouscrireAbonnementDemoResponse>), PaiementErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| PaiementErreur::NonAuthentifie)?;

    if payload.nombre_seance <= 1 {
        return Err(PaiementErreur::FormuleUnitaire);
    }
    if payload.duree_jours <= 0 {
        return Err(PaiementErreur::RequeteInvalide);
    }

    let mut transaction = state.db.begin().await?;
    let aujourd_hui = date_locale(&mut transaction).await?;

    let (date_debut, date_fin) = match payload.activite.as_str() {
        "aquabike" | "aquapower" | "aquagym" => {
            activer_abonnement_pour_sport(
                &mut transaction,
                client_id,
                &payload.activite,
                payload.nombre_seance,
                payload.nombre_seance,
                payload.duree_jours,
                aujourd_hui,
            )
            .await?
        }
        "combine-5-5" => {
            let valide = matches!(
                (payload.nombre_seance, payload.duree_jours),
                (10, 105) | (10, 42) | (20, 175)
            );
            if !valide {
                return Err(PaiementErreur::FormuleIntrouvable);
            }
            let seances_par_sport = payload.nombre_seance / 2;
            let (debut_bike, fin_bike) = activer_abonnement_pour_sport(
                &mut transaction,
                client_id,
                "aquabike",
                10,
                seances_par_sport,
                payload.duree_jours,
                aujourd_hui,
            )
            .await?;
            let (debut_power, fin_power) = activer_abonnement_pour_sport(
                &mut transaction,
                client_id,
                "aquapower",
                10,
                seances_par_sport,
                payload.duree_jours,
                aujourd_hui,
            )
            .await?;
            (debut_bike.min(debut_power), fin_bike.max(fin_power))
        }
        _ => return Err(PaiementErreur::FormuleIntrouvable),
    };

    transaction.commit().await?;

    Ok((
        StatusCode::CREATED,
        Json(SouscrireAbonnementDemoResponse {
            activite: payload.activite,
            nombre_seance: payload.nombre_seance,
            date_debut: date_debut.format("%d/%m/%Y").to_string(),
            date_fin: date_fin.format("%d/%m/%Y").to_string(),
        }),
    ))
}
