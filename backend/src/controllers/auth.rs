use axum::{
    Router,
    routing::{get, post},
};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/register", post(services::auth::register))
        .route("/login", post(services::auth::login))
        .route("/me", get(services::auth::get_current_user))
}
