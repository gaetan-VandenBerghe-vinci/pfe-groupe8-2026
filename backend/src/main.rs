mod controllers;
mod models;
mod state;
mod services;

use axum::Router;
use sqlx::postgres::PgPoolOptions;
use state::AppState;


#[tokio::main]
async fn main() {

    dotenvy::dotenv().ok(); // charge le fichier .env

    let database_url = std::env::var("DATABASE_URL")
        .expect("DATABASE_URL doit être définie");

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await
        .expect("connexion à la base impossible");

    // test rapide : doit afficher 1
    let un: i32 = sqlx::query_scalar("SELECT 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    println!("DB OK : {un}");


    let state = AppState { db: pool,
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
