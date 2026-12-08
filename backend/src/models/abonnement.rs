use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModePaiementAbonnement {
    EnLigne,
    CashComptoir,
}

#[derive(Serialize)]
pub struct ActiviteCatalogue {
    pub code: String,
    pub nom: String,
    pub formules: Vec<FormuleAbonnement>,
}

#[derive(Serialize)]
pub struct FormuleAbonnement {
    pub abonnement_id: i32,
    pub nombre_seance: i32,
    pub prix_centimes: i32,
    pub duree_jours: i32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AcheterAbonnementRequest {
    pub abonnement_id: i32,
    pub seance_id: i32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimulerPaiementAbonnementRequest {
    pub abonnement_id: i32,
    pub seance_id: i32,
    pub mode_paiement: ModePaiementAbonnement,
}

#[derive(Serialize)]
pub struct CheckoutAbonnementResponse {
    pub paiement_abonnement_id: i64,
    pub checkout_url: String,
}

#[derive(Serialize)]
pub struct EtatPaiementAbonnementResponse {
    pub statut: String,
    pub reservation_effectuee: Option<bool>,
    pub code_erreur: Option<String>,
    pub activite: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SouscrireAbonnementDemoRequest {
    pub activite: String,
    pub nombre_seance: i32,
    pub duree_jours: i32,
}

#[derive(Serialize)]
pub struct SouscrireAbonnementDemoResponse {
    pub activite: String,
    pub nombre_seance: i32,
    pub date_debut: String,
    pub date_fin: String,
}

#[derive(Serialize)]
pub struct MonAbonnement {
    pub ligne_abonnement_id: i32,
    pub activite_code: String,
    pub activite_nom: String,
    pub seances_total: i32,
    pub seances_restantes: i32,
    pub date_debut: String,
    pub date_fin: String,
    pub statut: String,
}
