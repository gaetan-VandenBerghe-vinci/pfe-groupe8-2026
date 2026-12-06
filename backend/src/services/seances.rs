use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};

use crate::{
    models::seance::{
        JourFerie, PeriodeFermetureCalendrier, PeriodeJoursFeries, Seance, SeanceFilters,
    },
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
        "SELECT s.seance_id,
                ts.code AS activite,
                s.date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
                CASE
                    WHEN s.etat = 'cancelled' THEN 'annulee'
                    WHEN s.heure_fin <= CURRENT_TIMESTAMP THEN 'terminee'
                    ELSE 'planifiee'
                END AS etat,
                s.motif_annulation,
                s.places_max,
                GREATEST(
                    s.places_max - (
                        SELECT COUNT(*)::integer
                        FROM inscriptions_seances AS i
                        WHERE i.seance_id = s.seance_id
                          AND i.date_annulation IS NULL
                    ),
                    0
                ) AS places_restantes
         FROM seances AS s
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE ($1::text IS NULL OR ts.code = $1)
           AND ($2::date IS NULL OR s.date >= $2)
           AND ($3::date IS NULL OR s.date <= $3)
         ORDER BY s.heure_debut, s.seance_id",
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

pub async fn get_periodes_fermeture(
    State(state): State<AppState>,
    Query(periode): Query<PeriodeJoursFeries>,
) -> Result<Json<Vec<PeriodeFermetureCalendrier>>, StatusCode> {
    if !(0..366).contains(&(periode.au - periode.du).num_days()) {
        return Err(StatusCode::BAD_REQUEST);
    }

    let fermetures = sqlx::query_as::<_, PeriodeFermetureCalendrier>(
        "SELECT date_debut, date_fin, motif
         FROM periodes_fermeture
         WHERE date_debut <= $2 AND date_fin >= $1
         ORDER BY date_debut, date_fin, periode_fermeture_id",
    )
    .bind(periode.du)
    .bind(periode.au)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(fermetures))
}
