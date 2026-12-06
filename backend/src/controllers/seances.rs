use axum::{Router, routing::get};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/", get(services::seances::get_seances))
        .route("/jours-feries", get(services::seances::get_jours_feries))
        .route(
            "/fermetures",
            get(services::seances::get_periodes_fermeture),
        )
}
