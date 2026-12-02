use axum::{Json, extract::State};

use crate::{models::user::User, state::AppState};


pub async fn get_user(State(state): State<AppState>) ->Json<Vec<User>>{
    let users = state.users.lock().unwrap();
    Json(users.clone())
}

pub async fn add_user(State(state): State<AppState>) ->Json<User>{
    let new_user = User{
        name: "fromUser".to_string(),
        email: "EEE".to_string()
    };
    let mut users = state.users.lock().unwrap();
    users.push(new_user.clone());
    Json(new_user)
}