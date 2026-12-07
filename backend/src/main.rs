mod auth;
mod controllers;
mod models;
mod services;
mod state;

use axum::{
    Router,
    http::{HeaderValue, Method, header},
};
use sqlx::postgres::PgPoolOptions;
use state::AppState;
use tower_http::cors::CorsLayer;

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok(); // charge le fichier .env

    let database_url = std::env::var("DATABASE_URL").expect("DATABASE_URL doit être définie");
    let jwt_secret = std::env::var("AUTH_JWT_SECRET").expect("AUTH_JWT_SECRET doit être définie");
    assert!(
        jwt_secret.len() >= 32,
        "AUTH_JWT_SECRET doit contenir au moins 32 octets"
    );
    let notifications = services::notifications::ServiceNotifications::depuis_configuration()
        .unwrap_or_else(|erreur| panic!("Configuration des notifications : {erreur}"));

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

    let state = AppState {
        db: pool,
        jwt_secret,
        notifications,
        mollie_api_key: std::env::var("MOLLIE_API_KEY").ok(),
        mollie_webhook_url: std::env::var("MOLLIE_WEBHOOK_URL").ok(),
        mollie_return_url: std::env::var("MOLLIE_RETURN_URL").ok(),
    };

    // build our application with a multiple route
    // our router
    let cors = CorsLayer::new()
        .allow_origin([
            HeaderValue::from_static("http://localhost:4200"),
            HeaderValue::from_static("http://127.0.0.1:4200"),
        ])
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION])
        .allow_credentials(true);

    let app = Router::new()
        .nest("/auth", controllers::auth::routes())
        .nest("/users", controllers::users::routes())
        .nest("/seances", controllers::seances::routes())
        .nest("/reservations", controllers::reservations::routes())
        .nest("/gestionnaire", controllers::gestionnaire::routes())
        .nest("/etudiant", controllers::etudiant::routes())
        .nest("/abonnements", controllers::abonnements::routes())
        .layer(cors)
        .with_state(state);

    // run our app with hyper, listening globally on port 3000
    let port = std::env::var("PORT").unwrap_or_else(|_| "3000".to_owned());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .unwrap();
    axum::serve(listener, app).await.unwrap();
}
