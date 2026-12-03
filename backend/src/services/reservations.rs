use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};

use crate::{
    models::reservation::{
        CreateReservation, CreditsReservation, Reservation, ReservationCreee,
    },
    state::AppState,
};

pub const COURRIEL_CLIENT_TEMPORAIRE: &str = "reservations.demo@kineline.test";

#[derive(Debug)]
pub enum ReservationErreur {
    CompteTemporaireAbsent,
    SeanceIntrouvable,
    SeanceAnnulee,
    SeancePassee,
    SeanceComplete,
    DejaReservee,
    AbonnementExpire,
    AbonnementEpuise,
    AbonnementInvalide,
    ErreurBase(sqlx::Error),
}

#[derive(Serialize)]
struct ReponseErreur {
    code: &'static str,
    message: &'static str,
}

impl From<sqlx::Error> for ReservationErreur {
    fn from(error: sqlx::Error) -> Self {
        Self::ErreurBase(error)
    }
}

impl IntoResponse for ReservationErreur {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            Self::CompteTemporaireAbsent => (
                StatusCode::NOT_FOUND,
                "compte_temporaire_absent",
                "Le compte de démonstration n'existe pas.",
            ),
            Self::SeanceIntrouvable => (
                StatusCode::NOT_FOUND,
                "seance_introuvable",
                "Cette séance n'existe pas.",
            ),
            Self::SeanceAnnulee => (
                StatusCode::CONFLICT,
                "seance_annulee",
                "Cette séance a été annulée.",
            ),
            Self::SeancePassee => (
                StatusCode::CONFLICT,
                "seance_passee",
                "Cette séance a déjà commencé.",
            ),
            Self::SeanceComplete => (
                StatusCode::CONFLICT,
                "seance_complete",
                "Cette séance est complète.",
            ),
            Self::DejaReservee => (
                StatusCode::CONFLICT,
                "deja_reservee",
                "Cette séance est déjà réservée.",
            ),
            Self::AbonnementExpire => (
                StatusCode::CONFLICT,
                "abonnement_expire",
                "Aucun abonnement valable à la date de cette séance.",
            ),
            Self::AbonnementEpuise => (
                StatusCode::CONFLICT,
                "abonnement_epuise",
                "Il ne reste plus de séance sur cet abonnement.",
            ),
            Self::AbonnementInvalide => (
                StatusCode::CONFLICT,
                "abonnement_invalide",
                "Aucun abonnement valide pour cette activité.",
            ),
            Self::ErreurBase(error) => {
                eprintln!("Erreur SQL dans la réservation: {error}");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "erreur_interne",
                    "La réservation n'a pas pu être traitée.",
                )
            }
        };
        (status, Json(ReponseErreur { code, message })).into_response()
    }
}

#[derive(Deserialize)]
pub struct FiltreCredits {
    seance_id: i32,
}

#[derive(FromRow)]
struct SeanceAReserver {
    seance_id: i32,
    type_sport_id: i32,
    date: NaiveDate,
    places_max: i32,
    etat: String,
    est_future: bool,
}

#[derive(FromRow)]
struct AbonnementDisponible {
    abonnement_id: i32,
    seances_restantes: i32,
}

#[derive(FromRow)]
struct EtatAbonnement {
    expire: bool,
    epuise: bool,
}

#[derive(FromRow)]
struct CreditsDisponibles {
    abonnement_valide: bool,
    seances_restantes: i32,
    code_erreur: Option<String>,
}

fn verifier_seance(
    etat: &str,
    est_future: bool,
    deja_reservee: bool,
    places_max: i32,
    places_prises: i64,
) -> Result<(), ReservationErreur> {
    if etat == "cancelled" {
        return Err(ReservationErreur::SeanceAnnulee);
    }
    if !est_future {
        return Err(ReservationErreur::SeancePassee);
    }
    if deja_reservee {
        return Err(ReservationErreur::DejaReservee);
    }
    if places_prises >= i64::from(places_max) {
        return Err(ReservationErreur::SeanceComplete);
    }
    Ok(())
}

fn verifier_abonnement(
    disponible: bool,
    etat: Option<EtatAbonnement>,
) -> Result<(), ReservationErreur> {
    if disponible {
        return Ok(());
    }
    match etat {
        Some(EtatAbonnement { expire: true, .. }) => Err(ReservationErreur::AbonnementExpire),
        Some(EtatAbonnement { epuise: true, .. }) => Err(ReservationErreur::AbonnementEpuise),
        _ => Err(ReservationErreur::AbonnementInvalide),
    }
}

async fn client_temporaire_id(base_donnees: &PgPool) -> Result<i32, ReservationErreur> {
    sqlx::query_scalar::<_, i32>("SELECT client_id FROM clients WHERE email = $1")
        .bind(COURRIEL_CLIENT_TEMPORAIRE)
        .fetch_optional(base_donnees)
        .await?
        .ok_or(ReservationErreur::CompteTemporaireAbsent)
}

pub async fn obtenir_reservations_client_temporaire(
    State(etat_application): State<AppState>,
) -> Result<Json<Vec<Reservation>>, ReservationErreur> {
    let id_client = client_temporaire_id(&etat_application.db).await?;
    let reservations = lister_reservations_client(&etat_application.db, id_client).await?;
    Ok(Json(reservations))
}

pub async fn lister_reservations_client(
    base_donnees: &PgPool,
    id_client: i32,
) -> Result<Vec<Reservation>, sqlx::Error> {
    sqlx::query_as::<_, Reservation>(
        "SELECT s.seance_id,
                ts.code AS activite,
                s.date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
                CASE
                    WHEN s.etat = 'cancelled' THEN 'annulee'
                    WHEN s.heure_fin <= CURRENT_TIMESTAMP THEN 'terminee'
                    ELSE 'planifiee'
                END AS etat,
                s.motif_annulation,
                i.date_annulation IS NOT NULL AS reservation_annulee,
                to_char(
                    i.date_inscription AT TIME ZONE 'Europe/Brussels',
                    'YYYY-MM-DD HH24:MI'
                ) AS inscrite_le
         FROM inscriptions_seances AS i
         JOIN seances AS s ON s.seance_id = i.seance_id
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE i.client_reservant_id = $1
         ORDER BY
             CASE
                 WHEN i.date_annulation IS NULL AND s.heure_fin >= CURRENT_TIMESTAMP THEN 0
                 ELSE 1
             END,
             s.heure_debut",
    )
    .bind(id_client)
    .fetch_all(base_donnees)
    .await
}

pub async fn obtenir_credits_client_temporaire(
    State(etat_application): State<AppState>,
    Query(filtre): Query<FiltreCredits>,
) -> Result<Json<CreditsReservation>, ReservationErreur> {
    let id_client = client_temporaire_id(&etat_application.db).await?;
    let credits = sqlx::query_as::<_, CreditsDisponibles>(
        "SELECT EXISTS (
                    SELECT 1
                    FROM abonnements AS a
                    WHERE a.client_id = $1
                      AND a.type_sport_id = cr.type_sport_id
                      AND a.etat IN ('actif', 'epuise')
                      AND a.date_debut <= s.date
                      AND a.date_fin >= s.date
                ) AS abonnement_valide,
                COALESCE((
                    SELECT SUM(a.seances_restantes)::integer
                    FROM abonnements AS a
                    WHERE a.client_id = $1
                      AND a.type_sport_id = cr.type_sport_id
                      AND a.etat = 'actif'
                      AND a.date_debut <= s.date
                      AND a.date_fin >= s.date
                ), 0)::integer AS seances_restantes,
                CASE
                    WHEN EXISTS (
                        SELECT 1
                        FROM abonnements AS a
                        WHERE a.client_id = $1
                          AND a.type_sport_id = cr.type_sport_id
                          AND a.etat IN ('actif', 'epuise')
                          AND a.date_debut <= s.date
                          AND a.date_fin >= s.date
                          AND a.seances_restantes > 0
                    ) THEN NULL
                    WHEN EXISTS (
                        SELECT 1
                        FROM abonnements AS a
                        WHERE a.client_id = $1
                          AND a.type_sport_id = cr.type_sport_id
                          AND a.date_fin < s.date
                          AND a.etat IN ('actif', 'epuise', 'expire')
                    ) THEN 'abonnement_expire'
                    WHEN EXISTS (
                        SELECT 1
                        FROM abonnements AS a
                        WHERE a.client_id = $1
                          AND a.type_sport_id = cr.type_sport_id
                          AND a.date_debut <= s.date
                          AND a.date_fin >= s.date
                          AND a.seances_restantes = 0
                          AND a.etat IN ('actif', 'epuise')
                    ) THEN 'abonnement_epuise'
                    ELSE 'abonnement_invalide'
                END AS code_erreur
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         WHERE s.seance_id = $2",
    )
    .bind(id_client)
    .bind(filtre.seance_id)
    .fetch_optional(&etat_application.db)
    .await?
    .ok_or(ReservationErreur::SeanceIntrouvable)?;

    Ok(Json(CreditsReservation {
        abonnement_valide: credits.abonnement_valide,
        seances_restantes: credits.seances_restantes,
        code_erreur: credits.code_erreur,
    }))
}

pub async fn creer_reservation_client_temporaire(
    State(etat_application): State<AppState>,
    Json(requete): Json<CreateReservation>,
) -> Result<(StatusCode, Json<ReservationCreee>), ReservationErreur> {
    let id_client = client_temporaire_id(&etat_application.db).await?;
    let mut transaction = etat_application.db.begin().await?;
    let seance = sqlx::query_as::<_, SeanceAReserver>(
        "SELECT s.seance_id,
                cr.type_sport_id,
                s.date,
                s.places_max,
                s.etat,
                s.heure_debut > CURRENT_TIMESTAMP AS est_future
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         WHERE s.seance_id = $1
         FOR UPDATE OF s",
    )
    .bind(requete.seance_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(ReservationErreur::SeanceIntrouvable)?;

    let deja_reservee = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (
             SELECT 1
             FROM inscriptions_seances
             WHERE seance_id = $1
               AND client_id = $2
               AND date_annulation IS NULL
         )",
    )
    .bind(seance.seance_id)
    .bind(id_client)
    .fetch_one(&mut *transaction)
    .await?;
    let places_prises = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)
         FROM inscriptions_seances
         WHERE seance_id = $1 AND date_annulation IS NULL",
    )
    .bind(seance.seance_id)
    .fetch_one(&mut *transaction)
    .await?;
    verifier_seance(
        &seance.etat,
        seance.est_future,
        deja_reservee,
        seance.places_max,
        places_prises,
    )?;

    let abonnement = sqlx::query_as::<_, AbonnementDisponible>(
        "SELECT abonnement_id, seances_restantes
         FROM abonnements
         WHERE client_id = $1
           AND type_sport_id = $2
           AND etat = 'actif'
           AND date_debut <= $3
           AND date_fin >= $3
           AND seances_restantes > 0
         ORDER BY date_fin, abonnement_id
         LIMIT 1
         FOR UPDATE",
    )
    .bind(id_client)
    .bind(seance.type_sport_id)
    .bind(seance.date)
    .fetch_optional(&mut *transaction)
    .await?;

    let diagnostic = if abonnement.is_none() {
        Some(
            sqlx::query_as::<_, EtatAbonnement>(
                "SELECT EXISTS (
                     SELECT 1 FROM abonnements
                     WHERE client_id = $1
                       AND type_sport_id = $2
                       AND date_fin < $3
                       AND etat IN ('actif', 'epuise', 'expire')
                 ) AS expire,
                 EXISTS (
                     SELECT 1 FROM abonnements
                     WHERE client_id = $1
                       AND type_sport_id = $2
                       AND date_debut <= $3
                       AND date_fin >= $3
                       AND seances_restantes = 0
                       AND etat IN ('actif', 'epuise')
                 ) AS epuise",
            )
            .bind(id_client)
            .bind(seance.type_sport_id)
            .bind(seance.date)
            .fetch_one(&mut *transaction)
            .await?,
        )
    } else {
        None
    };
    verifier_abonnement(abonnement.is_some(), diagnostic)?;
    let abonnement = abonnement.ok_or(ReservationErreur::AbonnementInvalide)?;

    let seances_restantes = sqlx::query_scalar::<_, i32>(
        "UPDATE abonnements
         SET seances_restantes = seances_restantes - 1,
             etat = CASE WHEN seances_restantes = 1 THEN 'epuise' ELSE etat END
         WHERE abonnement_id = $1 AND seances_restantes > 0
         RETURNING seances_restantes",
    )
    .bind(abonnement.abonnement_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(ReservationErreur::AbonnementEpuise)?;

    let inscription_seance_id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO inscriptions_seances (
             seance_id,
             client_id,
             abonnement_id,
             client_reservant_id
         )
         VALUES ($1, $2, $3, $2)
         RETURNING inscription_seance_id",
    )
    .bind(seance.seance_id)
    .bind(id_client)
    .bind(abonnement.abonnement_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|error| {
        if matches!(&error, sqlx::Error::Database(db_error) if db_error.code().as_deref() == Some("23505"))
        {
            ReservationErreur::DejaReservee
        } else {
            ReservationErreur::ErreurBase(error)
        }
    })?;

    transaction.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(ReservationCreee {
            inscription_seance_id,
            seance_id: seance.seance_id,
            seances_restantes,
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepte_une_seance_avec_place_et_abonnement() {
        assert!(verifier_seance("scheduled", true, false, 16, 15).is_ok());
        assert!(verifier_abonnement(true, None).is_ok());
    }

    #[test]
    fn refuse_une_seance_complete() {
        assert!(matches!(
            verifier_seance("scheduled", true, false, 16, 16),
            Err(ReservationErreur::SeanceComplete)
        ));
    }

    #[test]
    fn refuse_une_seance_deja_reservee() {
        assert!(matches!(
            verifier_seance("scheduled", true, true, 16, 1),
            Err(ReservationErreur::DejaReservee)
        ));
    }

    #[test]
    fn refuse_une_seance_passee() {
        assert!(matches!(
            verifier_seance("scheduled", false, false, 16, 1),
            Err(ReservationErreur::SeancePassee)
        ));
    }

    #[test]
    fn distingue_abonnement_expire_et_epuise() {
        assert!(matches!(
            verifier_abonnement(
                false,
                Some(EtatAbonnement {
                    expire: true,
                    epuise: false
                })
            ),
            Err(ReservationErreur::AbonnementExpire)
        ));
        assert!(matches!(
            verifier_abonnement(
                false,
                Some(EtatAbonnement {
                    expire: false,
                    epuise: true
                })
            ),
            Err(ReservationErreur::AbonnementEpuise)
        ));
    }
}
