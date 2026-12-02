use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};

use crate::{
    models::seance::{JourFerie, PeriodeJoursFeries, Seance, SeanceFilters},
    state::AppState,
};

pub async fn get_seances(
    State(state): State<AppState>,
    Query(filters): Query<SeanceFilters>,
) -> Result<Json<Vec<Seance>>, StatusCode> {
    if let (Some(du), Some(au)) = (filters.du, filters.au)
        && du > au
    {
        return Err(StatusCode::BAD_REQUEST);
    }

    let seances = sqlx::query_as::<_, Seance>(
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
                s.capacity AS places_max
         FROM session AS s
         JOIN recurring_slot AS rs ON rs.id = s.recurring_slot_id
         JOIN activity AS a ON a.id = rs.activity_id
         WHERE ($1::text IS NULL OR a.slug = $1)
           AND ($2::date IS NULL OR s.session_date >= $2)
           AND ($3::date IS NULL OR s.session_date <= $3)
         ORDER BY s.starts_at, s.id",
    )
    .bind(filters.activite)
    .bind(filters.du)
    .bind(filters.au)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(seances))
}

pub async fn get_jours_feries(
    State(state): State<AppState>,
    Query(periode): Query<PeriodeJoursFeries>,
) -> Result<Json<Vec<JourFerie>>, StatusCode> {
    if !(0..366).contains(&(periode.au - periode.du).num_days()) {
        return Err(StatusCode::BAD_REQUEST);
    }

    let jours_feries = sqlx::query_as::<_, JourFerie>(
        "SELECT holiday_date AS date, holiday_name AS nom
         FROM belgian_public_holidays($1, $2)
         ORDER BY holiday_date",
    )
    .bind(periode.du)
    .bind(periode.au)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(jours_feries))
}
