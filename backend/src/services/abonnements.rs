use axum::{Json, extract::State};
use sqlx::FromRow;

use crate::{
    models::abonnement::{ActiviteCatalogue, FormuleAbonnement},
    services::paiements::PaiementErreur,
    state::AppState,
};

#[derive(FromRow)]
struct LigneCatalogue {
    type_sport_id: i32,
    code: String,
    nom: String,
    abonnement_id: i32,
    nombre_seance: i32,
    prix_centimes: i32,
    duree_jours: i32,
}

pub async fn lister_catalogue(
    State(state): State<AppState>,
) -> Result<Json<Vec<ActiviteCatalogue>>, PaiementErreur> {
    let lignes = sqlx::query_as::<_, LigneCatalogue>(
        "SELECT ts.type_sport_id,
                ts.code,
                ts.nom,
                a.abonnement_id,
                a.nombre_seance,
                (a.prix * 100)::INTEGER AS prix_centimes,
                a.duree AS duree_jours
         FROM abonnements AS a
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         ORDER BY ts.nom, a.nombre_seance, a.duree, a.abonnement_id",
    )
    .fetch_all(&state.db)
    .await?;

    let mut activites: Vec<ActiviteCatalogue> = Vec::new();
    let mut derniere_activite_id = None;
    for ligne in lignes {
        if derniere_activite_id != Some(ligne.type_sport_id) {
            activites.push(ActiviteCatalogue {
                code: ligne.code,
                nom: ligne.nom,
                formules: Vec::new(),
            });
            derniere_activite_id = Some(ligne.type_sport_id);
        }

        if let Some(activite) = activites.last_mut() {
            activite.formules.push(FormuleAbonnement {
                abonnement_id: ligne.abonnement_id,
                nombre_seance: ligne.nombre_seance,
                prix_centimes: ligne.prix_centimes,
                duree_jours: ligne.duree_jours,
            });
        }
    }

    Ok(Json(activites))
}
