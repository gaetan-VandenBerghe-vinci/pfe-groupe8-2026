use axum::{Router, routing::get};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new().route(
        "/temporaire",
        get(services::reservations::obtenir_reservations_client_temporaire),
    )
}
