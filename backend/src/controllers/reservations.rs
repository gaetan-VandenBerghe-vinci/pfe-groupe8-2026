use axum::{
    Router,
    routing::{delete, get, post},
};

use crate::{services, state::AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/",
            get(services::reservations::obtenir_reservations_client)
                .post(services::reservations::creer_reservation_client),
        )
        .route(
            "/seances",
            get(services::reservations::lister_seances_reservables),
        )
        .route(
            "/credits",
            get(services::reservations::obtenir_credits_reservation),
        )
        .route(
            "/liste-attente",
            get(services::liste_attente::lister_attentes_client),
        )
        .route(
            "/liste-attente/{seance_id}",
            post(services::liste_attente::rejoindre_liste_attente)
                .delete(services::liste_attente::quitter_liste_attente),
        )
        .route(
            "/sans-abonnement",
            post(services::reservations::creer_reservation_sans_abonnement),
        )
        .route("/duo", post(services::reservations::creer_reservation_duo))
        .route(
            "/paiement/simulation",
            post(services::paiements::simuler_paiement_reservation),
        )
        .route(
            "/inscriptions/{inscription_id}",
            delete(services::reservations::annuler_inscription_client),
        )
        .route(
            "/invite",
            post(services::reservations::creer_reservation_invite),
        )
        .route(
            "/invite/consultation",
            post(services::reservations::consulter_annulation_invite),
        )
        .route(
            "/invite/annulation",
            post(services::reservations::annuler_reservation_invite),
        )
        .route(
            "/{seance_id}",
            delete(services::reservations::annuler_reservation_client),
        )
}
