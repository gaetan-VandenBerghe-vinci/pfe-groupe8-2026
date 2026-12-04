use axum::{Router, routing::get};

use crate::services;
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route("/", get(services::users::get_users))
}
