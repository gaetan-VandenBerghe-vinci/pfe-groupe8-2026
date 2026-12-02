use std::sync::{Arc, Mutex};


use crate::models::user::User;

#[derive(Clone)]
pub struct AppState{
    pub users: Arc<Mutex<Vec<User>>>
}