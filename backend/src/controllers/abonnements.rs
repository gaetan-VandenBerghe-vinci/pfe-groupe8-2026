use axum::{
    Router,
    routing::{get, post},
};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/",
            get(services::abonnements::lister_catalogue).post(services::paiements::creer_checkout),
        )
        .route("/simulation", post(services::paiements::simuler_paiement))
        .route(
            "/paiements/{paiement_id}",
            get(services::paiements::obtenir_etat_paiement),
        )
        .route("/mes", get(services::abonnements::lister_mes_abonnements))
        .route("/demo", post(services::abonnements::souscrire_abonnement_demo))
        .route("/webhook", post(services::paiements::webhook_mollie))
}
