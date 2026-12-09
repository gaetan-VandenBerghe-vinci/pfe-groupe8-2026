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
        ActiviteCatalogue, FormuleAbonnement, MonAbonnement, SouscrireAbonnementDemoRequest,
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

pub(crate) async fn synchroniser_abonnements_client(
    transaction: &mut Transaction<'_, Postgres>,
    client_id: i32,
    aujourd_hui: NaiveDate,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE abonnement_clients
         SET statut = 'TERMINE'
         WHERE client_id = $1
           AND statut = 'ACTIF'
           AND (nb_seance_restante <= 0 OR date_fin < $2)",
    )
    .bind(client_id)
    .bind(aujourd_hui)
    .execute(&mut **transaction)
    .await?;

    sqlx::query(
        "WITH candidats AS (
             SELECT DISTINCT ON (a.type_sport_id)
                    ac.ligne_abonnement_id,
                    a.duree
             FROM abonnement_clients AS ac
             JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
             WHERE ac.client_id = $1
               AND ac.statut = 'EN_ATTENTE'
               AND ac.nb_seance_restante > 0
               AND NOT EXISTS (
                   SELECT 1
                   FROM abonnement_clients AS actif
                   JOIN abonnements AS a_actif ON a_actif.abonnement_id = actif.abo_id
                   WHERE actif.client_id = $1
                     AND a_actif.type_sport_id = a.type_sport_id
                     AND actif.statut = 'ACTIF'
                     AND actif.nb_seance_restante > 0
                     AND actif.date_fin >= $2
               )
             ORDER BY a.type_sport_id, ac.date_debut, ac.ligne_abonnement_id
         )
         UPDATE abonnement_clients AS ac
         SET statut = 'ACTIF',
             date_debut = $2,
             date_fin = $2 + candidats.duree
         FROM candidats
         WHERE ac.ligne_abonnement_id = candidats.ligne_abonnement_id",
    )
    .bind(client_id)
    .bind(aujourd_hui)
    .execute(&mut **transaction)
    .await?;

    Ok(())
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

    let nb_abonnements_en_cours = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)::BIGINT
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         WHERE ac.client_id = $1
           AND a.type_sport_id = $2
           AND ac.statut IN ('ACTIF', 'EN_ATTENTE')
           AND ac.nb_seance_restante > 0
           AND ac.date_fin >= $3",
    )
    .bind(client_id)
    .bind(type_sport_id)
    .bind(aujourd_hui)
    .fetch_one(&mut **transaction)
    .await?;

    if nb_abonnements_en_cours >= 2 {
        return Err(PaiementErreur::LimiteAbonnementsAtteinte);
    }

    let date_fin_existante = sqlx::query_scalar::<_, Option<NaiveDate>>(
        "SELECT MAX(ac.date_fin)
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         WHERE ac.client_id = $1
           AND a.type_sport_id = $2
           AND ac.statut IN ('ACTIF', 'EN_ATTENTE')
           AND ac.nb_seance_restante > 0
           AND ac.date_fin >= $3",
    )
    .bind(client_id)
    .bind(type_sport_id)
    .bind(aujourd_hui)
    .fetch_one(&mut **transaction)
    .await?;

    let (statut, date_debut) = match date_fin_existante {
        Some(date_fin) => ("EN_ATTENTE", date_fin + Duration::days(1)),
        None => ("ACTIF", aujourd_hui),
    };
    let date_fin = date_debut + Duration::days(i64::from(duree_jours));

    sqlx::query(
        "INSERT INTO abonnement_clients (
             client_id, abo_id, date_debut, date_fin, nb_seance_restante, statut
         )
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(client_id)
    .bind(abonnement_id)
    .bind(date_debut)
    .bind(date_fin)
    .bind(nombre_seance_credit)
    .bind(statut)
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
    synchroniser_abonnements_client(&mut transaction, client_id, aujourd_hui).await?;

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
                payload.nombre_seance,
                seances_par_sport,
                payload.duree_jours,
                aujourd_hui,
            )
            .await?;
            let (debut_power, fin_power) = activer_abonnement_pour_sport(
                &mut transaction,
                client_id,
                "aquapower",
                payload.nombre_seance,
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

#[derive(FromRow)]
struct LigneMonAbonnement {
    ligne_abonnement_id: i32,
    activite_code: String,
    activite_nom: String,
    seances_total: i32,
    seances_restantes: i32,
    date_debut: NaiveDate,
    date_fin: NaiveDate,
    statut: String,
}

pub async fn lister_mes_abonnements(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<MonAbonnement>>, PaiementErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| PaiementErreur::NonAuthentifie)?;

    let mut transaction = state.db.begin().await?;
    let aujourd_hui = date_locale(&mut transaction).await?;
    synchroniser_abonnements_client(&mut transaction, client_id, aujourd_hui).await?;

    let lignes = sqlx::query_as::<_, LigneMonAbonnement>(
        "SELECT ac.ligne_abonnement_id,
                ts.code AS activite_code,
                ts.nom AS activite_nom,
                a.nombre_seance AS seances_total,
                ac.nb_seance_restante AS seances_restantes,
                ac.date_debut,
                ac.date_fin,
                ac.statut
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         WHERE ac.client_id = $1
         ORDER BY ts.nom,
                  CASE ac.statut
                      WHEN 'ACTIF' THEN 0
                      WHEN 'EN_ATTENTE' THEN 1
                      ELSE 2
                  END,
                  ac.date_debut,
                  ac.ligne_abonnement_id",
    )
    .bind(client_id)
    .fetch_all(&mut *transaction)
    .await?;
    transaction.commit().await?;

    let abonnements = lignes
        .into_iter()
        .map(|ligne| MonAbonnement {
            ligne_abonnement_id: ligne.ligne_abonnement_id,
            activite_code: ligne.activite_code,
            activite_nom: ligne.activite_nom,
            seances_total: ligne.seances_total,
            seances_restantes: ligne.seances_restantes,
            date_debut: ligne.date_debut.format("%d/%m/%Y").to_string(),
            date_fin: ligne.date_fin.format("%d/%m/%Y").to_string(),
            statut: ligne.statut,
        })
        .collect();

    Ok(Json(abonnements))
}
