use axum::routing::post;
use axum::{ Router, routing::get};

use crate::state::AppState;
use crate::services::{self};



pub fn routes() -> Router<AppState> {
    Router::new()
    .route("/", get(services::users::get_users))
    .route("/", post(services::users::add_user))
}
