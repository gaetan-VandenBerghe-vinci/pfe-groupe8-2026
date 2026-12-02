use axum::{ Router, routing::get};

use crate::state::AppState;
use crate::services::{self};



pub fn routes() -> Router<AppState> {
    Router::new()
    .route("/", get(services::users::get_user))
    .route("/add", get(services::users::add_user))
}
