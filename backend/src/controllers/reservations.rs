use axum::{Router, routing::{get, post}};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new().route(
        "/temporaire",
        get(services::reservations::obtenir_reservations_client_temporaire)
            .post(services::reservations::creer_reservation_client_temporaire),
    )
    .route(
        "/temporaire/credits",
        get(services::reservations::obtenir_credits_client_temporaire),
    )
}
