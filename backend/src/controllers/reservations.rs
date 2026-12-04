use axum::{
    Router,
    routing::{get, post},
};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/", get(services::reservations::obtenir_mes_reservations))
        .route(
            "/temporaire",
            get(services::reservations::obtenir_reservations_client_temporaire),
        )
        .route(
            "/{seance_id}/annulation",
            post(services::reservations::annuler_ma_reservation),
        )
}
