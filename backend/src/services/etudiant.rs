use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use sqlx::PgPool;

use crate::{
    auth::authenticated_client_id,
    models::{
        etudiant::{
            InscriptionCreeeEtudiant, InscriptionInviteEtudiant, ModifierPresenceEtudiant,
            PresenceEtudiant,
        },
        user::Role,
    },
    services::reservations::{
        ReservationErreur, charger_seance_transaction, verifier_reservabilite,
    },
    state::AppState,
};

async fn verifier_acces_etudiant(
    entetes: &HeaderMap,
    base_donnees: &PgPool,
    jwt_secret: &str,
) -> Result<(), StatusCode> {
    let client_id =
        authenticated_client_id(entetes, jwt_secret).map_err(|_| StatusCode::UNAUTHORIZED)?;
    let role = sqlx::query_scalar::<_, Role>("SELECT role FROM clients WHERE client_id = $1")
        .bind(client_id)
        .fetch_optional(base_donnees)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::UNAUTHORIZED)?;

    if role != Role::Etudiant {
        return Err(StatusCode::FORBIDDEN);
    }

    Ok(())
}

pub async fn lister_presences(
    State(etat_application): State<AppState>,
    Path(seance_id): Path<i32>,
    entetes: HeaderMap,
) -> Result<Json<Vec<PresenceEtudiant>>, StatusCode> {
    verifier_acces_etudiant(&entetes, &etat_application.db, &etat_application.jwt_secret).await?;

    let seance_existe: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM seances WHERE seance_id = $1)")
            .bind(seance_id)
            .fetch_one(&etat_application.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if !seance_existe {
        return Err(StatusCode::NOT_FOUND);
    }

    let presences = sqlx::query_as::<_, PresenceEtudiant>(
        "SELECT i.inscription_seance_id,
                CASE WHEN c.client_id IS NOT NULL
                    THEN concat_ws(' ', NULLIF(c.prenom, ''), c.nom)
                    ELSE i.nom_invite
                END AS nom,
                i.est_present AS present,
                i.paiement_effectue
         FROM inscriptions_seances AS i
         LEFT JOIN clients AS c ON c.client_id = i.client_id
         WHERE i.seance_id = $1 AND i.date_annulation IS NULL
         ORDER BY COALESCE(c.nom, i.nom_invite), i.inscription_seance_id",
    )
    .bind(seance_id)
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(presences))
}

pub async fn inscrire_invite(
    State(etat_application): State<AppState>,
    Path(seance_id): Path<i32>,
    entetes: HeaderMap,
    Json(requete): Json<InscriptionInviteEtudiant>,
) -> Result<(StatusCode, Json<InscriptionCreeeEtudiant>), StatusCode> {
    verifier_acces_etudiant(&entetes, &etat_application.db, &etat_application.jwt_secret).await?;

    let nom = requete.nom.trim();
    if nom.is_empty() || nom.chars().count() > 100 {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let seance = charger_seance_transaction(&mut transaction, seance_id)
        .await
        .map_err(status_reservation)?;
    verifier_reservabilite(&seance).map_err(status_reservation)?;

    let nombre_inscriptions: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)
         FROM inscriptions_seances
         WHERE seance_id = $1 AND date_annulation IS NULL",
    )
    .bind(seance_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if nombre_inscriptions >= i64::from(seance.places_max) {
        return Err(StatusCode::CONFLICT);
    }

    let inscription_seance_id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO inscriptions_seances (seance_id, nom_invite)
         VALUES ($1, $2)
         RETURNING inscription_seance_id",
    )
    .bind(seance.seance_id)
    .bind(nom)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    transaction
        .commit()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok((
        StatusCode::CREATED,
        Json(InscriptionCreeeEtudiant {
            inscription_seance_id,
        }),
    ))
}

pub async fn modifier_presence(
    State(etat_application): State<AppState>,
    Path((seance_id, inscription_seance_id)): Path<(i32, i64)>,
    entetes: HeaderMap,
    Json(requete): Json<ModifierPresenceEtudiant>,
) -> Result<StatusCode, StatusCode> {
    verifier_acces_etudiant(&entetes, &etat_application.db, &etat_application.jwt_secret).await?;

    if requete.paiement_effectue == Some(false)
        || (requete.present.is_none() && requete.paiement_effectue.is_none())
    {
        return Err(StatusCode::BAD_REQUEST);
    }

    let resultat = sqlx::query(
        "UPDATE inscriptions_seances
         SET est_present = COALESCE($3, est_present),
             paiement_effectue = paiement_effectue OR COALESCE($4, FALSE)
         WHERE seance_id = $1
           AND inscription_seance_id = $2
           AND date_annulation IS NULL",
    )
    .bind(seance_id)
    .bind(inscription_seance_id)
    .bind(requete.present)
    .bind(requete.paiement_effectue)
    .execute(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if resultat.rows_affected() != 1 {
        return Err(StatusCode::NOT_FOUND);
    }

    Ok(StatusCode::NO_CONTENT)
}

fn status_reservation(erreur: ReservationErreur) -> StatusCode {
    match erreur {
        ReservationErreur::SeanceIntrouvable => StatusCode::NOT_FOUND,
        ReservationErreur::SeanceAnnulee
        | ReservationErreur::SeancePassee
        | ReservationErreur::SeanceComplete
        | ReservationErreur::PeriodeFermeture => StatusCode::CONFLICT,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    }
}
