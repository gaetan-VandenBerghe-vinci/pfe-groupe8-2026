use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Serialize, FromRow)]
pub struct SeanceGestionnaire {
    pub seance_id: i32,
    pub activite: String,
    pub date: String,
    pub heure_debut: String,
    pub heure_fin: String,
    pub places_max: i32,
    pub places_restantes: i32,
}

#[derive(Serialize, FromRow)]
pub struct ClientGestionnaire {
    pub client_id: i32,
    pub nom: String,
    pub email: String,
}

#[derive(Serialize, FromRow)]
pub struct InscriptionGestionnaire {
    pub inscription_seance_id: i64,
    pub client_id: i32,
    pub nom: String,
    pub email: String,
    pub abonnement_utilise: bool,
}

#[derive(Deserialize)]
pub struct InscriptionClientGestionnaire {
    pub client_id: i32,
}

#[derive(Serialize)]
pub struct InscriptionCreeeGestionnaire {
    pub inscription_seance_id: i64,
    pub seances_restantes: Option<i32>,
}

#[derive(Serialize)]
pub struct InscriptionRetireeGestionnaire {
    pub seances_restantes: Option<i32>,
}
