use serde::{Deserialize, Serialize};
use sqlx::FromRow;

// Ce qu'on renvoie : une ligne de la table
#[derive(Serialize, FromRow)]
pub struct User {
    #[serde(rename = "id")]
    pub client_id: i32,
    #[serde(rename = "name")]
    pub nom: String,
    pub email: String,
}

#[derive(Deserialize)]
pub struct RegisterRequest {
    #[serde(rename = "name")]
    pub nom: String,
    pub email: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct AuthResponse {
    pub access_token: String,
    pub token_type: &'static str,
    pub expires_in: u64,
    pub user: User,
}

#[derive(Serialize)]
pub struct ApiError {
    pub error: &'static str,
}
