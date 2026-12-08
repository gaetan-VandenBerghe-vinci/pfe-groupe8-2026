use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Type};

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "role_utilisateur", rename_all = "snake_case")]
pub enum Role {
    #[default]
    Client,
    Etudiant,
    Gestionnaire,
}

#[derive(Serialize, FromRow)]
pub struct User {
    #[serde(rename = "id")]
    pub client_id: i32,
    pub name: String,
    pub prenom: Option<String>,
    pub nom: String,
    pub date_naissance: Option<NaiveDate>,
    pub email: String,
    pub role: Role,
}

#[derive(Deserialize)]
pub struct RegisterRequest {
    pub prenom: String,
    pub nom: String,
    pub date_naissance: NaiveDate,
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub role: Role,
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
