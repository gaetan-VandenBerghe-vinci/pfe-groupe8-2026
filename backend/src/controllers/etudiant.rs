use axum::{
    Router,
    routing::{get, patch},
};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/seances/{seance_id}/presences",
            get(services::etudiant::lister_presences).post(services::etudiant::inscrire_invite),
        )
        .route(
            "/seances/{seance_id}/presences/{inscription_seance_id}",
            patch(services::etudiant::modifier_presence),
        )
}
