use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Serialize, FromRow)]
pub struct PresenceEtudiant {
    pub inscription_seance_id: i64,
    pub nom: String,
    pub present: bool,
    pub paiement_effectue: bool,
}

#[derive(Deserialize)]
pub struct InscriptionInviteEtudiant {
    pub nom: String,
}

#[derive(Serialize)]
pub struct InscriptionCreeeEtudiant {
    pub inscription_seance_id: i64,
}

#[derive(Deserialize)]
pub struct ModifierPresenceEtudiant {
    pub present: Option<bool>,
    pub paiement_effectue: Option<bool>,
}
