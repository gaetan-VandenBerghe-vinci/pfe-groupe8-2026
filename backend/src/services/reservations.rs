use axum::{Json, extract::State, http::StatusCode};
use sqlx::PgPool;

use crate::{models::reservation::Reservation, state::AppState};

pub const COURRIEL_CLIENT_TEMPORAIRE: &str = "reservations.demo@kineline.test";

pub async fn obtenir_reservations_client_temporaire(
    State(etat_application): State<AppState>,
) -> Result<Json<Vec<Reservation>>, StatusCode> {
    let id_client = sqlx::query_scalar::<_, i32>("SELECT client_id FROM clients WHERE email = $1")
        .bind(COURRIEL_CLIENT_TEMPORAIRE)
        .fetch_optional(&etat_application.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;

    let reservations = lister_reservations_client(&etat_application.db, id_client)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(reservations))
}

pub async fn lister_reservations_client(
    base_donnees: &PgPool,
    id_client: i32,
) -> Result<Vec<Reservation>, sqlx::Error> {
    sqlx::query_as::<_, Reservation>(
        "SELECT s.seance_id,
                ts.code AS activite,
                s.date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
                CASE
                    WHEN s.etat IN ('annulee', 'cancelled') THEN 'annulee'
                    WHEN s.heure_fin <= CURRENT_TIMESTAMP THEN 'terminee'
                    ELSE 'planifiee'
                END AS etat,
                s.motif_annulation,
                r.date_annulation IS NOT NULL AS reservation_annulee,
                to_char(
                    r.date_inscription AT TIME ZONE 'Europe/Brussels',
                    'YYYY-MM-DD HH24:MI'
                ) AS inscrite_le
         FROM inscriptions_seances AS r
         JOIN seances AS s ON s.seance_id = r.seance_id
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE r.client_id = $1
         ORDER BY
             CASE
                 WHEN r.date_annulation IS NULL AND s.heure_fin >= CURRENT_TIMESTAMP THEN 0
                 ELSE 1
             END,
             s.heure_debut",
    )
    .bind(id_client)
    .fetch_all(base_donnees)
    .await
}
