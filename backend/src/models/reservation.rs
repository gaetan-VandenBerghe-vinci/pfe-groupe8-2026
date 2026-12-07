use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Serialize, FromRow)]
pub struct Reservation {
    pub inscription_seance_id: i64,
    pub seance_id: i32,
    pub activite: String,
    pub date: NaiveDate,
    pub heure_debut: String,
    pub heure_fin: String,
    pub etat: String,
    pub motif_annulation: Option<String>,
    pub reservation_annulee: bool,
    pub annulation_possible: bool,
    pub inscrite_le: String,
    pub prix_unitaire_centimes: Option<i32>,
}

#[derive(Deserialize)]
pub struct CreateReservation {
    pub seance_id: i32,
}

#[derive(Deserialize)]
pub struct CreateReservationInvite {
    pub seance_id: i32,
    pub nom: String,
    pub email: String,
}

#[derive(Deserialize)]
pub struct LienAnnulationInvite {
    pub jeton: String,
}

#[derive(Serialize)]
pub struct ReservationInviteCreee {
    pub email_envoye: bool,
}

#[derive(Serialize)]
pub struct AnnulationInvite {
    pub activite: String,
    pub date_seance: String,
    pub heure_debut: String,
    pub annulation_possible: bool,
    pub reservation_annulee: bool,
}

#[derive(Serialize)]
pub struct ReservationCreee {
    pub inscription_seance_id: i64,
    pub seance_id: i32,
    pub seances_restantes: i32,
}

#[derive(Serialize)]
pub struct CreditsReservation {
    pub abonnement_valide: bool,
    pub seances_restantes: i32,
    pub code_erreur: Option<String>,
    pub tarif_unitaire_centimes: Option<i32>,
}

#[derive(Serialize)]
pub struct ReservationAnnulee {
    pub seance_id: i32,
    pub seances_restantes: Option<i32>,
}
