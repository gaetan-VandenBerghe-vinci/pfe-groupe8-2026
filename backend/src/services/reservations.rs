use axum::{Json, extract::State, http::StatusCode};
use sqlx::PgPool;

use crate::{models::reservation::Reservation, state::AppState};

pub const COURRIEL_CLIENT_TEMPORAIRE: &str = "reservations.demo@kineline.test";

pub async fn obtenir_reservations_client_temporaire(
    State(etat_application): State<AppState>,
) -> Result<Json<Vec<Reservation>>, StatusCode> {
    let id_client = sqlx::query_scalar::<_, i32>("SELECT id FROM users WHERE email = $1")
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
        "SELECT s.id AS seance_id,
                a.slug AS activite,
                s.session_date AS date,
                to_char(s.starts_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.ends_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
                CASE
                    WHEN s.status = 'cancelled' THEN 'annulee'
                    WHEN s.ends_at <= CURRENT_TIMESTAMP THEN 'terminee'
                    ELSE 'planifiee'
                END AS etat,
                s.cancellation_reason AS motif_annulation,
                r.cancelled_at IS NOT NULL AS reservation_annulee,
                to_char(
                    r.registered_at AT TIME ZONE 'Europe/Brussels',
                    'YYYY-MM-DD HH24:MI'
                ) AS inscrite_le
         FROM registration AS r
         JOIN session AS s ON s.id = r.session_id
         JOIN recurring_slot AS rs ON rs.id = s.recurring_slot_id
         JOIN activity AS a ON a.id = rs.activity_id
         WHERE r.user_id = $1
         ORDER BY
             CASE
                 WHEN r.cancelled_at IS NULL AND s.ends_at >= CURRENT_TIMESTAMP THEN 0
                 ELSE 1
             END,
             s.starts_at",
    )
    .bind(id_client)
    .fetch_all(base_donnees)
    .await
}
