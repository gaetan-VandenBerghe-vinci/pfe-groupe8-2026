use axum::{extract::State, http::StatusCode, Json};

use crate::{
    models::user::{CreateUser, User},
    state::AppState,
};

pub async fn get_users(
    State(state): State<AppState>,
) -> Result<Json<Vec<User>>, StatusCode> {
    let users = sqlx::query_as::<_, User>("SELECT client_id, nom, email FROM clients")
        .fetch_all(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(users))
}

pub async fn add_user(
    State(state): State<AppState>,
    Json(payload): Json<CreateUser>, // toujours en dernier
) -> Result<(StatusCode, Json<User>), StatusCode> {
    let user = sqlx::query_as::<_, User>(
        "INSERT INTO clients (nom, email) VALUES ($1, $2) RETURNING client_id, nom, email",
    )
    .bind(payload.nom)
    .bind(payload.email)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok((StatusCode::CREATED, Json(user)))
}
