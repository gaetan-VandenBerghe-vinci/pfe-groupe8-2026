use serde::{Deserialize, Serialize};
use sqlx::FromRow;

// Ce qu'on renvoie : une ligne de la table
#[derive(Serialize, FromRow)]
pub struct User {
    pub id: i32,
    pub name: String,
    pub email: String,
}

// Ce qu'on reçoit du client : pas d'id, c'est la base qui le génère
#[derive(Deserialize)]
pub struct CreateUser {
    pub name: String,
    pub email: String,
}