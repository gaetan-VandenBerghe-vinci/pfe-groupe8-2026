use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use sqlx::PgPool;

use crate::{
    models::reservation::Reservation, services::auth::utilisateur_authentifie, state::AppState,
};

pub const COURRIEL_CLIENT_TEMPORAIRE: &str = "reservations.demo@kineline.test";

pub async fn obtenir_mes_reservations(
    State(etat_application): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Reservation>>, StatusCode> {
    let client = utilisateur_authentifie(&etat_application, &headers)
        .await
        .map_err(|(statut, _)| statut)?;
    let reservations = lister_reservations_client(&etat_application.db, client.client_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(reservations))
}

pub async fn obtenir_reservations_client_temporaire(
    State(etat_application): State<AppState>,
) -> Result<Json<Vec<Reservation>>, StatusCode> {
    let id_client = sqlx::query_scalar::<_, i32>(
        "SELECT client_id FROM clients WHERE email = $1 AND password_hash IS NULL",
    )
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

async fn lister_reservations_client(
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
                    WHEN s.etat = 'cancelled' THEN 'annulee'
                    WHEN s.heure_fin <= CURRENT_TIMESTAMP THEN 'terminee'
                    ELSE 'planifiee'
                END AS etat,
                s.motif_annulation,
                i.date_annulation IS NOT NULL AS reservation_annulee,
                (i.date_annulation IS NULL AND s.etat = 'scheduled'
                    AND s.heure_debut > CURRENT_TIMESTAMP) AS annulable,
                to_char(
                    i.date_inscription AT TIME ZONE 'Europe/Brussels',
                    'YYYY-MM-DD HH24:MI'
                ) AS inscrite_le
         FROM inscriptions_seances AS i
         JOIN seances AS s ON s.seance_id = i.seance_id
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE i.client_id = $1
         ORDER BY
             CASE
                 WHEN i.date_annulation IS NULL AND s.heure_fin >= CURRENT_TIMESTAMP THEN 0
                 ELSE 1
             END,
             s.heure_debut",
    )
    .bind(id_client)
    .fetch_all(base_donnees)
    .await
}

pub async fn annuler_ma_reservation(
    State(etat_application): State<AppState>,
    Path(seance_id): Path<i32>,
    headers: HeaderMap,
) -> Result<StatusCode, StatusCode> {
    let client = utilisateur_authentifie(&etat_application, &headers)
        .await
        .map_err(|(statut, _)| statut)?;

    let annulation = sqlx::query_as::<_, (String, String, String)>(
        "UPDATE inscriptions_seances AS i
         SET date_annulation = statement_timestamp()
         FROM seances AS s
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE i.seance_id = s.seance_id
           AND i.seance_id = $1 AND i.client_id = $2
           AND i.date_annulation IS NULL
           AND s.etat = 'scheduled' AND s.heure_debut > statement_timestamp()
         RETURNING ts.nom,
                   to_char(s.date, 'DD/MM/YYYY'),
                   to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI')",
    )
    .bind(seance_id)
    .bind(client.client_id)
    .fetch_optional(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let Some((activite, date, heure)) = annulation else {
        let deja_annulee = sqlx::query_scalar::<_, bool>(
            "SELECT date_annulation IS NOT NULL FROM inscriptions_seances
             WHERE seance_id = $1 AND client_id = $2",
        )
        .bind(seance_id)
        .bind(client.client_id)
        .fetch_optional(&etat_application.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

        return match deja_annulee {
            Some(true) => Ok(StatusCode::NO_CONTENT),
            Some(false) => Err(StatusCode::CONFLICT),
            None => Err(StatusCode::NOT_FOUND),
        };
    };

    if let Err(erreur) = etat_application
        .notifications
        .notifier_annulation_reservation(&client.nom, &activite, &date, &heure)
        .await
    {
        eprintln!("Échec de la notification pour l’annulation de la séance {seance_id} : {erreur}");
    }

    Ok(StatusCode::NO_CONTENT)
}
