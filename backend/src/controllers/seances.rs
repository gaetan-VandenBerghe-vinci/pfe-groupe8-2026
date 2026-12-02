use axum::{Router, routing::get};

use crate::state::AppState;

pub fn routes() -> Router<AppState>{
    Router::new()
    .route("/", get(get_seance))
}

async fn get_seance()-> &'static str{
    "test de la seance"
}