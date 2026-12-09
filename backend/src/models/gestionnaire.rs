use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use super::user::Role;

#[derive(Serialize, FromRow)]
pub struct AbonnementGestionnaire {
    pub source: String,
    pub abonnement_id: i64,
    pub client_id: i32,
    pub nom: String,
    pub email: String,
    pub activite: String,
    pub seances_total: i32,
    pub seances_restantes: i32,
    pub date_debut: NaiveDate,
    pub date_fin: NaiveDate,
    pub statut: String,
    pub jours_restants: i32,
}

#[derive(Deserialize)]
pub struct ProlongerAbonnementRequete {
    pub quantite: i32,
    pub unite: UniteProlongationAbonnement,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UniteProlongationAbonnement {
    Jours,
    Mois,
    Annees,
}

impl UniteProlongationAbonnement {
    pub fn limite_quantite(&self) -> i32 {
        match self {
            Self::Jours => 3650,
            Self::Mois => 120,
            Self::Annees => 10,
        }
    }

    pub fn valeur_sql(&self) -> &'static str {
        match self {
            Self::Jours => "jours",
            Self::Mois => "mois",
            Self::Annees => "annees",
        }
    }
}

#[derive(Serialize, FromRow)]
pub struct AbonnementProlongeGestionnaire {
    pub date_fin: NaiveDate,
    pub statut: String,
    pub jours_restants: i32,
}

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
pub struct SeanceAnnuleeGestionnaire {
    pub seance_id: i32,
    pub activite: String,
    pub date: String,
    pub heure_debut: String,
    pub heure_fin: String,
    pub motif_annulation: Option<String>,
    pub motif_blocage_reactivation: Option<String>,
}

#[derive(Serialize, FromRow)]
pub struct ClientGestionnaire {
    pub client_id: i32,
    pub nom: String,
    pub email: String,
    pub role: Role,
    pub a_reservation_recente: bool,
}

#[derive(Serialize)]
pub struct SuppressionClientGestionnaire {
    pub client_id: i32,
    pub reservations_annulees: usize,
}

#[derive(Serialize, FromRow)]
pub struct InscriptionGestionnaire {
    pub inscription_seance_id: i64,
    pub client_id: Option<i32>,
    pub nom: String,
    pub email: String,
    pub abonnement_utilise: bool,
}

#[derive(Serialize, FromRow)]
pub struct ClientRetireGestionnaire {
    pub client_id: i32,
    pub nom: String,
    pub email: String,
    pub date_retrait: String,
    pub abonnement_utilise: bool,
}

#[derive(Deserialize)]
pub struct InscriptionClientGestionnaire {
    pub client_id: i32,
    #[serde(default)]
    pub utiliser_credit: Option<bool>,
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

#[derive(Deserialize)]
pub struct PeriodeFermetureRequete {
    pub date_debut: NaiveDate,
    pub date_fin: NaiveDate,
    pub motif: String,
}

#[derive(Serialize, FromRow)]
pub struct PeriodeFermetureGestionnaire {
    pub periode_fermeture_id: i32,
    pub date_debut: NaiveDate,
    pub date_fin: NaiveDate,
    pub motif: String,
}

#[derive(Serialize)]
pub struct ResultatFermetureGestionnaire {
    pub seances_annulees: usize,
    pub inscriptions_annulees: usize,
    pub credits_restitues: usize,
}

#[derive(Deserialize)]
pub struct RequeteStatistiquesGestionnaire {
    pub periode: Option<String>,
}

#[derive(FromRow)]
pub struct StatistiquesActiviteBrutes {
    pub activite: String,
    pub seances_planifiees: i64,
    pub seances_annulees: i64,
    pub reservations: i64,
    pub places_totales: i64,
}

#[derive(Serialize)]
pub struct StatistiquesActiviteGestionnaire {
    pub activite: String,
    pub seances_planifiees: i64,
    pub seances_annulees: i64,
    pub reservations: i64,
    pub places_totales: i64,
    pub taux_remplissage: f64,
}

#[derive(Serialize)]
pub struct StatistiquesGestionnaire {
    pub periode_debut: NaiveDate,
    pub periode_fin: NaiveDate,
    pub seances_totales: i64,
    pub seances_annulees: i64,
    pub taux_annulation: f64,
    pub reservations: i64,
    pub places_totales: i64,
    pub taux_remplissage: f64,
    pub clients_total: i64,
    pub clients_actifs: i64,
    pub clients_inactifs: i64,
    pub taux_inactivite: f64,
    pub activites: Vec<StatistiquesActiviteGestionnaire>,
}
