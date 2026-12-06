use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Deserialize)]
pub struct SeanceFilters {
    pub activite: Option<String>,
    pub du: Option<NaiveDate>,
    pub au: Option<NaiveDate>,
}

#[derive(Deserialize)]
pub struct PeriodeJoursFeries {
    pub du: NaiveDate,
    pub au: NaiveDate,
}

#[derive(Serialize, FromRow)]
pub struct JourFerie {
    pub date: NaiveDate,
    pub nom: String,
}

#[derive(Serialize, FromRow)]
pub struct PeriodeFermetureCalendrier {
    pub date_debut: NaiveDate,
    pub date_fin: NaiveDate,
    pub motif: String,
}

#[derive(Serialize, FromRow)]
pub struct Seance {
    pub seance_id: i32,
    pub activite: String,
    pub date: NaiveDate,
    pub heure_debut: String,
    pub heure_fin: String,
    pub etat: String,
    pub motif_annulation: Option<String>,
    pub places_max: i32,
    pub places_restantes: i32,
}
