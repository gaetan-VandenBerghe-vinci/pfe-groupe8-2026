use chrono::NaiveDate;
use serde::Serialize;
use sqlx::FromRow;

#[derive(Serialize, FromRow)]
pub struct Reservation {
    pub seance_id: i32,
    pub activite: String,
    pub date: NaiveDate,
    pub heure_debut: String,
    pub heure_fin: String,
    pub etat: String,
    pub motif_annulation: Option<String>,
    pub reservation_annulee: bool,
    pub annulable: bool,
    pub inscrite_le: String,
}
