mod controllers;
mod models;
mod state;
mod services;

use std::sync::{Arc, Mutex};

use axum::{Router};
use state::AppState;
use crate::models::user::User;


#[tokio::main(flavor = "current_thread")]
async fn main() {

    let user1 = User{
        name: "Test".to_string(),
        email: "test@gmail.com".to_string()
    };

    let user2 = User{
        name: "Test2".to_string(),
        email: "test2@gmail.com".to_string()
    };

    let state = AppState{
        users: Arc::new(Mutex::new(vec![user1, user2]))
    };
    
    // build our application with a multiple route
    // our router
    let app = Router::new()
        .nest("/users", controllers::users::routes())
        .nest("/seances", controllers::seances::routes())
        .with_state(state)
    ;

    // run our app with hyper, listening globally on port 3000
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
