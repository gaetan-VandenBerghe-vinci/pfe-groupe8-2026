use axum::{
    Router,
    routing::{get, post},
};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/auth/login", post(services::gestionnaire::connexion))
        .route("/auth/logout", post(services::gestionnaire::deconnexion))
        .route("/auth/me", get(services::gestionnaire::profil))
        .merge(services::gestionnaire::routes_gestionnaire())
}
