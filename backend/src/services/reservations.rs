use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::NaiveDate;
use lettre::Address;
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgPool, Postgres, QueryBuilder, Transaction};

use super::{auth::is_valid_email, liste_attente};
use crate::{
    auth::authenticated_client_id,
    models::{
        reservation::{
            AnnulationInvite, CreateReservation, CreateReservationDuo, CreateReservationInvite,
            CreditsReservation, LienAnnulationInvite, ParticipantAnnulationInvite, Reservation,
            ReservationAnnulee, ReservationCreee, ReservationInviteCreee, ReservationUnitaireCreee,
        },
        seance::{Seance, SeanceFilters},
    },
    state::AppState,
};

#[derive(Debug)]
pub enum ReservationErreur {
    NonAuthentifie,
    FiltresInvalides,
    SeanceIntrouvable,
    SeanceAnnulee,
    SeancePassee,
    SeanceComplete,
    PlacesDuoInsuffisantes,
    SeanceDisponible,
    DejaEnAttente,
    AttenteIntrouvable,
    TarifUnitaireRequis,
    TarifUnitaireModifie,
    TarifUnitaireIndisponible,
    PeriodeFermeture,
    DejaReservee,
    AbonnementAbsent,
    AbonnementExpire,
    AbonnementEpuise,
    AbonnementInvalide,
    AbonnementUtilisable,
    CoordonneesInvitesInvalides,
    NomAccompagnantInvalide,
    LienAnnulationInvalide,
    ErreurJeton,
    ReservationAccueil,
    InscriptionIntrouvable,
    AnnulationTropTard,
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
            Self::NonAuthentifie => (
                StatusCode::UNAUTHORIZED,
                "auth_requise",
                "Connectez-vous pour effectuer cette action.",
            ),
            Self::FiltresInvalides => (
                StatusCode::BAD_REQUEST,
                "filtres_invalides",
                "La période demandée est invalide.",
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
            Self::PlacesDuoInsuffisantes => (
                StatusCode::CONFLICT,
                "places_duo_insuffisantes",
                "Il ne reste qu’une place pour cette séance.",
            ),
            Self::SeanceDisponible => (
                StatusCode::CONFLICT,
                "seance_disponible",
                "Une place est disponible. Vous pouvez réserver la séance directement.",
            ),
            Self::DejaEnAttente => (
                StatusCode::CONFLICT,
                "deja_en_attente",
                "Vous êtes déjà sur la liste d’attente de cette séance.",
            ),
            Self::AttenteIntrouvable => (
                StatusCode::NOT_FOUND,
                "attente_introuvable",
                "Votre demande ne figure plus dans la liste d’attente.",
            ),
            Self::TarifUnitaireRequis => (
                StatusCode::CONFLICT,
                "tarif_unitaire_requis",
                "Acceptez le tarif à l’unité ou utilisez un abonnement valable pour cette séance.",
            ),
            Self::TarifUnitaireModifie => (
                StatusCode::CONFLICT,
                "tarif_unitaire_modifie",
                "Le tarif à l’unité a changé. Vérifiez le nouveau prix avant de confirmer.",
            ),
            Self::TarifUnitaireIndisponible => (
                StatusCode::CONFLICT,
                "tarif_unitaire_indisponible",
                "Le tarif à l’unité est indisponible pour cette activité.",
            ),
            Self::PeriodeFermeture => (
                StatusCode::CONFLICT,
                "periode_fermeture",
                "Cette séance tombe pendant une période de fermeture.",
            ),
            Self::DejaReservee => (
                StatusCode::CONFLICT,
                "deja_reservee",
                "Cette séance est déjà réservée.",
            ),
            Self::AbonnementAbsent => (
                StatusCode::CONFLICT,
                "abonnement_absent",
                "Vous ne possédez pas d'abonnement.",
            ),
            Self::AbonnementExpire => (
                StatusCode::CONFLICT,
                "abonnement_expire",
                "Aucun abonnement ne couvre la date de cette séance.",
            ),
            Self::AbonnementEpuise => (
                StatusCode::CONFLICT,
                "abonnement_epuise",
                "Il ne reste plus de séance sur votre abonnement.",
            ),
            Self::AbonnementInvalide => (
                StatusCode::CONFLICT,
                "abonnement_invalide",
                "Aucun abonnement actif ne couvre cette activité.",
            ),
            Self::AbonnementUtilisable => (
                StatusCode::CONFLICT,
                "abonnement_utilisable",
                "Un abonnement avec des crédits couvre cette séance.",
            ),
            Self::CoordonneesInvitesInvalides => (
                StatusCode::BAD_REQUEST,
                "coordonnees_invite_invalides",
                "Le nom ou l’adresse e-mail est invalide.",
            ),
            Self::NomAccompagnantInvalide => (
                StatusCode::BAD_REQUEST,
                "nom_accompagnant_invalide",
                "Indiquez le nom et le prénom de la personne qui vous accompagne.",
            ),
            Self::LienAnnulationInvalide => (
                StatusCode::NOT_FOUND,
                "lien_annulation_invalide",
                "Ce lien de réservation est invalide.",
            ),
            Self::ErreurJeton => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "erreur_interne",
                "La réservation n'a pas pu être traitée.",
            ),
            Self::ReservationAccueil => (
                StatusCode::CONFLICT,
                "reservation_accueil",
                "Cette activité se réserve uniquement à l'accueil à partir du 1er février 2027.",
            ),
            Self::InscriptionIntrouvable => (
                StatusCode::NOT_FOUND,
                "inscription_introuvable",
                "Cette réservation active n'existe pas.",
            ),
            Self::AnnulationTropTard => (
                StatusCode::CONFLICT,
                "annulation_trop_tard",
                "Le délai d'annulation est dépassé.",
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
pub(super) struct SeanceAReserver {
    pub(super) seance_id: i32,
    pub(super) type_sport_id: i32,
    pub(super) date: NaiveDate,
    pub(super) places_max: i32,
    etat: String,
    est_future: bool,
    periode_fermeture: bool,
}

#[derive(FromRow)]
pub(super) struct AbonnementDisponible {
    pub(super) ligne_abonnement_id: i32,
    nb_seance_restante: i32,
}

#[derive(FromRow)]
struct DiagnosticAbonnement {
    abonnement_existant: bool,
    sport_correspondant: bool,
    expire: bool,
    epuise: bool,
}

#[derive(FromRow)]
struct InscriptionAAnnuler {
    inscription_seance_id: i64,
    seance_id: i32,
    ligne_abonnement_id: Option<i32>,
    abonnement_legacy_id: Option<i32>,
    annulation_possible: bool,
    reservation_annulee: bool,
    nom_client: String,
    activite: String,
    date_seance: String,
    heure_debut: String,
}

enum Participant<'a> {
    Client(i32),
    Invite(&'a str),
}

#[derive(Clone, Copy)]
enum SelectionInscription {
    ClientSeance { client_id: i32, seance_id: i32 },
    ClientInscription { client_id: i32, inscription_id: i64 },
    GroupeInvite { principale_id: i64 },
}

fn verifier_seance(
    etat: &str,
    est_future: bool,
    periode_fermeture: bool,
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
    if periode_fermeture {
        return Err(ReservationErreur::PeriodeFermeture);
    }
    if deja_reservee {
        return Err(ReservationErreur::DejaReservee);
    }
    if places_prises >= i64::from(places_max) {
        return Err(ReservationErreur::SeanceComplete);
    }
    Ok(())
}

fn erreur_abonnement(diagnostic: &DiagnosticAbonnement) -> ReservationErreur {
    if !diagnostic.abonnement_existant {
        ReservationErreur::AbonnementAbsent
    } else if !diagnostic.sport_correspondant {
        ReservationErreur::AbonnementInvalide
    } else if diagnostic.expire {
        ReservationErreur::AbonnementExpire
    } else if diagnostic.epuise {
        ReservationErreur::AbonnementEpuise
    } else {
        ReservationErreur::AbonnementInvalide
    }
}

fn code_erreur_abonnement(error: &ReservationErreur) -> &'static str {
    match error {
        ReservationErreur::AbonnementAbsent => "abonnement_absent",
        ReservationErreur::AbonnementExpire => "abonnement_expire",
        ReservationErreur::AbonnementEpuise => "abonnement_epuise",
        _ => "abonnement_invalide",
    }
}

pub async fn lister_seances_reservables(
    State(state): State<AppState>,
    Query(filters): Query<SeanceFilters>,
) -> Result<Json<Vec<Seance>>, ReservationErreur> {
    if let (Some(du), Some(au)) = (filters.du, filters.au)
        && du > au
    {
        return Err(ReservationErreur::FiltresInvalides);
    }

    let seances = sqlx::query_as::<_, Seance>(
        "SELECT s.seance_id,
                ts.code AS activite,
                s.date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
                'planifiee'::text AS etat,
                s.motif_annulation,
                s.places_max,
                GREATEST(
                    s.places_max - (
                        SELECT COUNT(*)::integer
                        FROM inscriptions_seances AS i
                        WHERE i.seance_id = s.seance_id
                          AND i.date_annulation IS NULL
                    ),
                    0
                ) AS places_restantes
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE s.etat = 'scheduled'
           AND s.heure_debut > CURRENT_TIMESTAMP
           AND ($1::text IS NULL OR ts.code = $1)
           AND ($2::date IS NULL OR s.date >= $2)
           AND ($3::date IS NULL OR s.date <= $3)
           AND NOT EXISTS (
               SELECT 1
               FROM periodes_fermeture AS pf
               WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
           )
         ORDER BY s.heure_debut, s.seance_id",
    )
    .bind(filters.activite)
    .bind(filters.du)
    .bind(filters.au)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(seances))
}

pub async fn obtenir_reservations_client(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<Reservation>>, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let reservations = lister_reservations_client(&state.db, client_id).await?;
    Ok(Json(reservations))
}

pub async fn lister_reservations_client(
    base_donnees: &PgPool,
    id_client: i32,
) -> Result<Vec<Reservation>, sqlx::Error> {
    sqlx::query_as::<_, Reservation>(
        "SELECT i.inscription_seance_id,
                s.seance_id,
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
                s.heure_debut > CURRENT_TIMESTAMP
                    AND CASE
                        WHEN ts.code = 'aquagym'
                         AND (s.heure_debut AT TIME ZONE 'Europe/Brussels')::time < TIME '12:00'
                        THEN CURRENT_TIMESTAMP <
                            (((s.date - 1) + TIME '20:00') AT TIME ZONE 'Europe/Brussels')
                        ELSE CURRENT_TIMESTAMP <
                            ((s.date + TIME '12:00') AT TIME ZONE 'Europe/Brussels')
                    END AS annulation_possible,
                to_char(
                    i.date_inscription AT TIME ZONE 'Europe/Brussels',
                    'YYYY-MM-DD HH24:MI'
                ) AS inscrite_le,
                i.prix_unitaire_centimes,
                CASE WHEN i.inscription_principale_id IS NOT NULL THEN i.nom_invite END
                    AS nom_accompagnant
         FROM inscriptions_seances AS i
         LEFT JOIN inscriptions_seances AS principale
           ON principale.inscription_seance_id = i.inscription_principale_id
         JOIN seances AS s ON s.seance_id = i.seance_id
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE COALESCE(principale.client_reservant_id, i.client_reservant_id) = $1
           AND i.date_annulation IS NULL
         ORDER BY
             CASE
                 WHEN s.heure_fin >= CURRENT_TIMESTAMP THEN 0
                 ELSE 1
             END,
             s.heure_debut, i.inscription_seance_id",
    )
    .bind(id_client)
    .fetch_all(base_donnees)
    .await
}

pub async fn obtenir_credits_reservation(
    State(state): State<AppState>,
    Query(filtre): Query<FiltreCredits>,
    headers: axum::http::HeaderMap,
) -> Result<Json<CreditsReservation>, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let seance = charger_seance(&state.db, filtre.seance_id).await?;
    verifier_reservabilite(&seance)?;

    let abonnement = chercher_abonnement_disponible(
        &state.db,
        client_id,
        seance.type_sport_id,
        seance.date,
        None,
    )
    .await?;
    let (abonnement_valide, seances_restantes, code_erreur) = match abonnement {
        Some(abonnement) => (true, abonnement.nb_seance_restante, None),
        None => {
            let diagnostic =
                diagnostiquer_abonnement(&state.db, client_id, seance.type_sport_id, seance.date)
                    .await?;
            let erreur = erreur_abonnement(&diagnostic);
            (false, 0, Some(code_erreur_abonnement(&erreur).to_owned()))
        }
    };

    Ok(Json(CreditsReservation {
        abonnement_valide,
        seances_restantes,
        code_erreur,
        tarif_unitaire_centimes: lire_tarif_unitaire(&state.db, seance.type_sport_id).await?,
    }))
}

pub(super) async fn lire_tarif_unitaire<'e>(
    executeur: impl sqlx::PgExecutor<'e>,
    type_sport_id: i32,
) -> Result<Option<i32>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT (prix * 100)::integer FROM abonnements
         WHERE type_sport_id = $1 AND nombre_seance = 1 AND duree = 1",
    )
    .bind(type_sport_id)
    .fetch_optional(executeur)
    .await
}

pub async fn creer_reservation_client(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(requete): Json<CreateReservation>,
) -> Result<(StatusCode, Json<ReservationCreee>), ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let reservation = reserver_seance(&state.db, client_id, requete.seance_id).await?;

    Ok((StatusCode::CREATED, Json(reservation)))
}

pub(super) async fn reserver_seance(
    base_donnees: &PgPool,
    client_id: i32,
    seance_id: i32,
) -> Result<ReservationCreee, ReservationErreur> {
    let mut transaction = base_donnees.begin().await?;
    let seance = preparer_reservation(
        &mut transaction,
        seance_id,
        Participant::Client(client_id),
        1,
    )
    .await?;

    let abonnement = chercher_abonnement_disponible(
        base_donnees,
        client_id,
        seance.type_sport_id,
        seance.date,
        Some(&mut transaction),
    )
    .await?;
    let Some(abonnement) = abonnement else {
        let diagnostic =
            diagnostiquer_abonnement(base_donnees, client_id, seance.type_sport_id, seance.date)
                .await?;
        return Err(erreur_abonnement(&diagnostic));
    };

    let seances_restantes =
        debiter_credit(&mut transaction, abonnement.ligne_abonnement_id).await?;

    let inscription_seance_id = inserer_inscription_client(
        &mut transaction,
        seance.seance_id,
        client_id,
        Some(abonnement.ligne_abonnement_id),
        None,
    )
    .await?;

    transaction.commit().await?;
    Ok(ReservationCreee {
        inscription_seance_id,
        seance_id: seance.seance_id,
        seances_restantes,
    })
}

pub(super) async fn debiter_credit(
    transaction: &mut Transaction<'_, Postgres>,
    ligne_abonnement_id: i32,
) -> Result<i32, ReservationErreur> {
    let resultat = sqlx::query_as::<_, (i32, i32)>(
        "UPDATE abonnement_clients
         SET nb_seance_restante = nb_seance_restante - 1,
             statut = CASE WHEN nb_seance_restante = 1 THEN 'TERMINE' ELSE statut END
         WHERE ligne_abonnement_id = $1 AND nb_seance_restante > 0
         RETURNING nb_seance_restante, client_id",
    )
    .bind(ligne_abonnement_id)
    .fetch_optional(&mut **transaction)
    .await?
    .ok_or(ReservationErreur::AbonnementEpuise)?;

    if resultat.0 == 0 {
        let aujourd_hui = crate::services::paiements::date_locale(transaction).await?;
        crate::services::abonnements::synchroniser_abonnements_client(
            transaction,
            resultat.1,
            aujourd_hui,
        )
        .await?;
    }

    Ok(resultat.0)
}

pub(super) async fn inserer_inscription_client(
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
    client_id: i32,
    ligne_abonnement_id: Option<i32>,
    prix_unitaire_centimes: Option<i32>,
) -> Result<i64, ReservationErreur> {
    let status_paiement = if prix_unitaire_centimes.is_some() {
        Some("en_attente_comptoir")
    } else {
        ligne_abonnement_id.map(|_| "non_requis")
    };
    sqlx::query_scalar::<_, i64>(
        "INSERT INTO inscriptions_seances (
             seance_id,
             client_id,
             ligne_abonnement_id,
             status_paiement,
             prix_unitaire_centimes,
             client_reservant_id
         )
         VALUES ($1, $2, $3, $4, $5, $2)
         RETURNING inscription_seance_id",
    )
    .bind(seance_id)
    .bind(client_id)
    .bind(ligne_abonnement_id)
    .bind(status_paiement)
    .bind(prix_unitaire_centimes)
    .fetch_one(&mut **transaction)
    .await
    .map_err(erreur_inscription)
}

pub async fn creer_reservation_sans_abonnement(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(requete): Json<CreateReservation>,
) -> Result<(StatusCode, Json<ReservationUnitaireCreee>), ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let mut transaction = state.db.begin().await?;
    let seance = preparer_reservation(
        &mut transaction,
        requete.seance_id,
        Participant::Client(client_id),
        1,
    )
    .await?;

    if chercher_abonnement_disponible(
        &state.db,
        client_id,
        seance.type_sport_id,
        seance.date,
        Some(&mut transaction),
    )
    .await?
    .is_some()
    {
        return Err(ReservationErreur::AbonnementUtilisable);
    }

    let inscription_seance_id =
        inserer_inscription_client(&mut transaction, seance.seance_id, client_id, None, None)
            .await?;
    transaction.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(ReservationUnitaireCreee {
            inscription_seance_id,
        }),
    ))
}

pub async fn creer_reservation_duo(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(requete): Json<CreateReservationDuo>,
) -> Result<StatusCode, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let nom = valider_nom_accompagnant(&requete.accompagnant.nom)?;
    let mut transaction = state.db.begin().await?;
    let seance = preparer_reservation(
        &mut transaction,
        requete.seance_id,
        Participant::Client(client_id),
        2,
    )
    .await?;
    let tarif = verifier_tarif_duo(
        &mut transaction,
        &seance,
        requete.accompagnant.tarif_unitaire_centimes,
    )
    .await?;
    let abonnement = chercher_abonnement_disponible(
        &state.db,
        client_id,
        seance.type_sport_id,
        seance.date,
        Some(&mut transaction),
    )
    .await?;
    let ligne_abonnement_id = match abonnement {
        Some(abonnement) if requete.utiliser_credit => {
            debiter_credit(&mut transaction, abonnement.ligne_abonnement_id).await?;
            Some(abonnement.ligne_abonnement_id)
        }
        Some(_) => return Err(ReservationErreur::AbonnementUtilisable),
        None if requete.utiliser_credit => {
            let diagnostic =
                diagnostiquer_abonnement(&state.db, client_id, seance.type_sport_id, seance.date)
                    .await?;
            return Err(erreur_abonnement(&diagnostic));
        }
        None => None,
    };
    let principale = inserer_inscription_client(
        &mut transaction,
        seance.seance_id,
        client_id,
        ligne_abonnement_id,
        ligne_abonnement_id.is_none().then_some(tarif),
    )
    .await?;
    inserer_accompagnant(&mut transaction, seance.seance_id, principale, nom, tarif).await?;
    sqlx::query("DELETE FROM liste_attente_seances WHERE seance_id = $1 AND client_id = $2")
        .bind(seance.seance_id)
        .bind(client_id)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(StatusCode::CREATED)
}

pub async fn creer_reservation_invite(
    State(state): State<AppState>,
    Json(requete): Json<CreateReservationInvite>,
) -> Result<(StatusCode, Json<ReservationInviteCreee>), ReservationErreur> {
    let nom = requete.nom.trim();
    let email = requete.email.trim().to_lowercase();
    if nom.is_empty() || nom.chars().count() > 100 || !is_valid_email(&email) {
        return Err(ReservationErreur::CoordonneesInvitesInvalides);
    }
    let adresse: Address = email
        .parse()
        .map_err(|_| ReservationErreur::CoordonneesInvitesInvalides)?;
    let accompagnant = requete
        .accompagnant
        .as_ref()
        .map(|accompagnant| {
            valider_nom_accompagnant(&accompagnant.nom)
                .map(|nom| (nom, accompagnant.tarif_unitaire_centimes))
        })
        .transpose()?;

    let mut alea = [0_u8; 32];
    OsRng.try_fill_bytes(&mut alea).map_err(|erreur| {
        eprintln!("Impossible de générer le jeton d’annulation : {erreur}");
        ReservationErreur::ErreurJeton
    })?;
    let jeton = URL_SAFE_NO_PAD.encode(alea);
    let empreinte = Sha256::digest(alea);

    let mut transaction = state.db.begin().await?;
    let seance = preparer_reservation(
        &mut transaction,
        requete.seance_id,
        Participant::Invite(&email),
        if accompagnant.is_some() { 2 } else { 1 },
    )
    .await?;
    let tarif = match accompagnant {
        Some((_, tarif_accepte)) => {
            Some(verifier_tarif_duo(&mut transaction, &seance, tarif_accepte).await?)
        }
        None => None,
    };
    let principale = sqlx::query_scalar(
        "INSERT INTO inscriptions_seances
             (seance_id, nom_invite, email_invite, empreinte_annulation,
              status_paiement, prix_unitaire_centimes)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING inscription_seance_id",
    )
    .bind(seance.seance_id)
    .bind(nom)
    .bind(&email)
    .bind(&empreinte[..])
    .bind(tarif.map(|_| "en_attente_comptoir"))
    .bind(tarif)
    .fetch_one(&mut *transaction)
    .await
    .map_err(erreur_inscription)?;
    if let (Some((nom, _)), Some(tarif)) = (accompagnant, tarif) {
        inserer_accompagnant(&mut transaction, seance.seance_id, principale, nom, tarif).await?;
    }

    let (activite, heure): (String, String) = sqlx::query_as(
        "SELECT ts.nom, to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI')
         FROM seances AS s
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE s.seance_id = $1",
    )
    .bind(seance.seance_id)
    .fetch_one(&mut *transaction)
    .await?;
    transaction.commit().await?;

    let date = seance.date.format("%d/%m/%Y").to_string();
    let envoi = state
        .notifications
        .confirmer_reservation_invite(
            adresse,
            nom,
            &activite,
            &date,
            &heure,
            &jeton,
            accompagnant.map(|(nom, _)| nom),
        )
        .await;
    if let Err(erreur) = &envoi {
        eprintln!(
            "Échec de la confirmation de réservation pour la séance {} : {erreur}",
            seance.seance_id
        );
    }
    Ok((
        StatusCode::CREATED,
        Json(ReservationInviteCreee {
            inscription_seance_id: principale,
            email_envoye: envoi.is_ok(),
            jeton_annulation: jeton,
        }),
    ))
}

fn valider_nom_accompagnant(nom: &str) -> Result<&str, ReservationErreur> {
    let nom = nom.trim();
    if nom.is_empty() || nom.chars().count() > 100 {
        return Err(ReservationErreur::NomAccompagnantInvalide);
    }
    Ok(nom)
}

async fn verifier_tarif_duo(
    transaction: &mut Transaction<'_, Postgres>,
    seance: &SeanceAReserver,
    tarif_accepte: i32,
) -> Result<i32, ReservationErreur> {
    let tarif = lire_tarif_unitaire(&mut **transaction, seance.type_sport_id)
        .await?
        .ok_or(ReservationErreur::TarifUnitaireIndisponible)?;
    if tarif != tarif_accepte {
        return Err(ReservationErreur::TarifUnitaireModifie);
    }
    Ok(tarif)
}

async fn inserer_accompagnant(
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
    inscription_principale_id: i64,
    nom: &str,
    tarif: i32,
) -> Result<(), ReservationErreur> {
    sqlx::query(
        "INSERT INTO inscriptions_seances
             (seance_id, inscription_principale_id, nom_invite, prix_unitaire_centimes, status_paiement)
         VALUES ($1, $2, $3, $4, 'en_attente_comptoir')",
    )
    .bind(seance_id)
    .bind(inscription_principale_id)
    .bind(nom)
    .bind(tarif)
    .execute(&mut **transaction)
    .await
    .map_err(erreur_inscription)?;
    Ok(())
}

async fn preparer_reservation(
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
    participant: Participant<'_>,
    places_demandees: i64,
) -> Result<SeanceAReserver, ReservationErreur> {
    let seance = charger_seance_transaction(transaction, seance_id).await?;
    if !reservation_en_ligne_autorisee(transaction, seance.type_sport_id).await? {
        return Err(ReservationErreur::ReservationAccueil);
    }

    let (client_id, email_invite) = match participant {
        Participant::Client(id) => (Some(id), None),
        Participant::Invite(email) => (None, Some(email)),
    };
    let (deja_reservee, places_prises): (bool, i64) = sqlx::query_as(
        "SELECT COALESCE(bool_or(
                    COALESCE(principale.client_id, i.client_id) = $2 OR
                    COALESCE(principale.email_invite, i.email_invite) = $3
                ), false), COUNT(*)
         FROM inscriptions_seances AS i
         LEFT JOIN inscriptions_seances AS principale
           ON principale.inscription_seance_id = i.inscription_principale_id
         WHERE i.seance_id = $1 AND i.date_annulation IS NULL",
    )
    .bind(seance_id)
    .bind(client_id)
    .bind(email_invite)
    .fetch_one(&mut **transaction)
    .await?;
    verifier_seance(
        &seance.etat,
        seance.est_future,
        seance.periode_fermeture,
        deja_reservee,
        seance.places_max,
        places_prises,
    )?;
    if i64::from(seance.places_max) - places_prises < places_demandees {
        return Err(ReservationErreur::PlacesDuoInsuffisantes);
    }
    Ok(seance)
}

pub(super) async fn reservation_en_ligne_autorisee(
    transaction: &mut Transaction<'_, Postgres>,
    type_sport_id: i32,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT code NOT IN ('aquagym', 'aquapower')
           OR (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date < DATE '2027-02-01'
         FROM type_sports
         WHERE type_sport_id = $1",
    )
    .bind(type_sport_id)
    .fetch_one(&mut **transaction)
    .await
}

fn erreur_inscription(erreur: sqlx::Error) -> ReservationErreur {
    if matches!(&erreur, sqlx::Error::Database(erreur) if erreur.is_unique_violation()) {
        ReservationErreur::DejaReservee
    } else {
        ReservationErreur::ErreurBase(erreur)
    }
}

pub async fn annuler_reservation_client(
    State(state): State<AppState>,
    Path(seance_id): Path<i32>,
    headers: axum::http::HeaderMap,
) -> Result<Json<ReservationAnnulee>, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let mut transaction = state.db.begin().await?;
    verrouiller_seance_annulation(&mut transaction, seance_id).await?;
    let inscription = charger_inscriptions_annulation(
        &mut *transaction,
        SelectionInscription::ClientSeance {
            client_id,
            seance_id,
        },
        true,
    )
    .await?
    .into_iter()
    .next()
    .ok_or(ReservationErreur::InscriptionIntrouvable)?;
    finaliser_annulation(&state, transaction, inscription)
        .await
        .map(Json)
}

pub async fn annuler_inscription_client(
    State(state): State<AppState>,
    Path(inscription_id): Path<i64>,
    headers: axum::http::HeaderMap,
) -> Result<Json<ReservationAnnulee>, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let selection = SelectionInscription::ClientInscription {
        client_id,
        inscription_id,
    };
    let seance_id = charger_inscriptions_annulation(&state.db, selection, false)
        .await?
        .first()
        .ok_or(ReservationErreur::InscriptionIntrouvable)?
        .seance_id;

    let mut transaction = state.db.begin().await?;
    verrouiller_seance_annulation(&mut transaction, seance_id).await?;
    let inscription = charger_inscriptions_annulation(&mut *transaction, selection, true)
        .await?
        .into_iter()
        .next()
        .ok_or(ReservationErreur::InscriptionIntrouvable)?;
    finaliser_annulation(&state, transaction, inscription)
        .await
        .map(Json)
}

pub async fn consulter_annulation_invite(
    State(state): State<AppState>,
    Json(lien): Json<LienAnnulationInvite>,
) -> Result<Json<AnnulationInvite>, ReservationErreur> {
    let empreinte = empreinte_jeton(&lien.jeton)?;
    let (principale_id, _) = identifier_reservation_invite(&state.db, &empreinte).await?;
    let inscriptions = charger_inscriptions_annulation(
        &state.db,
        SelectionInscription::GroupeInvite { principale_id },
        false,
    )
    .await?;
    let principale = inscriptions
        .first()
        .ok_or(ReservationErreur::LienAnnulationInvalide)?;
    let participants = if inscriptions.len() > 1 {
        inscriptions
            .iter()
            .map(|inscription| ParticipantAnnulationInvite {
                inscription_seance_id: inscription.inscription_seance_id,
                nom: inscription.nom_client.clone(),
                annulation_possible: inscription.annulation_possible,
                reservation_annulee: inscription.reservation_annulee,
            })
            .collect()
    } else {
        Vec::new()
    };
    Ok(Json(AnnulationInvite {
        activite: principale.activite.clone(),
        date_seance: principale.date_seance.clone(),
        heure_debut: principale.heure_debut.clone(),
        annulation_possible: principale.annulation_possible,
        reservation_annulee: principale.reservation_annulee,
        participants,
    }))
}

pub async fn annuler_reservation_invite(
    State(state): State<AppState>,
    Json(lien): Json<LienAnnulationInvite>,
) -> Result<StatusCode, ReservationErreur> {
    let empreinte = empreinte_jeton(&lien.jeton)?;
    let mut transaction = state.db.begin().await?;
    let (principale_id, seance_id) =
        identifier_reservation_invite(&mut *transaction, &empreinte).await?;
    verrouiller_seance_annulation(&mut transaction, seance_id).await?;
    let inscription_id = lien.inscription_seance_id.unwrap_or(principale_id);
    let inscription = charger_inscriptions_annulation(
        &mut *transaction,
        SelectionInscription::GroupeInvite { principale_id },
        true,
    )
    .await?
    .into_iter()
    .find(|inscription| inscription.inscription_seance_id == inscription_id)
    .ok_or(ReservationErreur::LienAnnulationInvalide)?;
    if !inscription.reservation_annulee {
        finaliser_annulation(&state, transaction, inscription).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn identifier_reservation_invite<'e>(
    executeur: impl sqlx::PgExecutor<'e>,
    empreinte: &[u8],
) -> Result<(i64, i32), ReservationErreur> {
    sqlx::query_as(
        "SELECT inscription_seance_id, seance_id
         FROM inscriptions_seances WHERE empreinte_annulation = $1",
    )
    .bind(empreinte)
    .fetch_optional(executeur)
    .await?
    .ok_or(ReservationErreur::LienAnnulationInvalide)
}

pub(super) fn empreinte_jeton(jeton: &str) -> Result<[u8; 32], ReservationErreur> {
    if jeton.len() != 43 {
        return Err(ReservationErreur::LienAnnulationInvalide);
    }
    let alea = URL_SAFE_NO_PAD
        .decode(jeton)
        .map_err(|_| ReservationErreur::LienAnnulationInvalide)?;
    Ok(Sha256::digest(alea).into())
}

async fn verrouiller_seance_annulation(
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
) -> Result<(), ReservationErreur> {
    sqlx::query_scalar::<_, i32>(
        "SELECT seance_id
         FROM seances
         WHERE seance_id = $1
         FOR UPDATE",
    )
    .bind(seance_id)
    .fetch_optional(&mut **transaction)
    .await?
    .ok_or(ReservationErreur::SeanceIntrouvable)?;
    Ok(())
}

async fn charger_inscriptions_annulation<'e>(
    executeur: impl sqlx::PgExecutor<'e>,
    selection: SelectionInscription,
    verrouiller: bool,
) -> Result<Vec<InscriptionAAnnuler>, sqlx::Error> {
    let mut requete = QueryBuilder::<Postgres>::new(
        "SELECT i.inscription_seance_id,
                i.seance_id,
                i.ligne_abonnement_id,
                i.abonnement_id AS abonnement_legacy_id,
                i.date_annulation IS NOT NULL AS reservation_annulee,
                i.date_annulation IS NULL AND s.heure_debut > statement_timestamp()
                    AND CASE
                        WHEN ts.code = 'aquagym'
                         AND (s.heure_debut AT TIME ZONE 'Europe/Brussels')::time < TIME '12:00'
                        THEN statement_timestamp() <
                            (((s.date - 1) + TIME '20:00') AT TIME ZONE 'Europe/Brussels')
                        ELSE statement_timestamp() <
                            ((s.date + TIME '12:00') AT TIME ZONE 'Europe/Brussels')
                    END AS annulation_possible,
                COALESCE(c.nom, i.nom_invite) AS nom_client,
                ts.nom AS activite,
                to_char(s.date, 'DD/MM/YYYY') AS date_seance,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut
         FROM inscriptions_seances AS i
         LEFT JOIN inscriptions_seances AS principale
           ON principale.inscription_seance_id = i.inscription_principale_id
         LEFT JOIN clients AS c ON c.client_id = i.client_id
         JOIN seances AS s ON s.seance_id = i.seance_id
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
          WHERE ",
    );
    match selection {
        SelectionInscription::ClientSeance {
            client_id,
            seance_id,
        } => {
            requete
                .push("i.seance_id = ")
                .push_bind(seance_id)
                .push(" AND i.client_id = ")
                .push_bind(client_id)
                .push(" AND i.date_annulation IS NULL");
        }
        SelectionInscription::ClientInscription {
            client_id,
            inscription_id,
        } => {
            requete
                .push("i.inscription_seance_id = ")
                .push_bind(inscription_id)
                .push(" AND COALESCE(principale.client_reservant_id, i.client_reservant_id) = ")
                .push_bind(client_id)
                .push(" AND i.date_annulation IS NULL");
        }
        SelectionInscription::GroupeInvite { principale_id } => {
            requete
                .push("i.inscription_seance_id = ")
                .push_bind(principale_id)
                .push(" OR i.inscription_principale_id = ")
                .push_bind(principale_id)
                .push(" ORDER BY i.inscription_principale_id NULLS FIRST");
        }
    }
    if verrouiller {
        requete.push(" FOR UPDATE OF i");
    }
    requete.build_query_as().fetch_all(executeur).await
}

async fn finaliser_annulation(
    state: &AppState,
    mut transaction: Transaction<'_, Postgres>,
    inscription: InscriptionAAnnuler,
) -> Result<ReservationAnnulee, ReservationErreur> {
    if !inscription.annulation_possible {
        return Err(ReservationErreur::AnnulationTropTard);
    }

    sqlx::query(
        "UPDATE inscriptions_seances
         SET date_annulation = statement_timestamp()
         WHERE inscription_seance_id = $1",
    )
    .bind(inscription.inscription_seance_id)
    .execute(&mut *transaction)
    .await?;

    liste_attente::verrouiller_credits_promotion(
        &mut transaction,
        inscription.seance_id,
        inscription.ligne_abonnement_id,
    )
    .await?;

    let seances_restantes = if let Some(ligne_abonnement_id) = inscription.ligne_abonnement_id {
        Some(
            sqlx::query_scalar::<_, i32>(
                "UPDATE abonnement_clients
                 SET nb_seance_restante = nb_seance_restante + 1,
                     statut = CASE WHEN statut = 'TERMINE' THEN 'ACTIF' ELSE statut END
                 WHERE ligne_abonnement_id = $1
                 RETURNING nb_seance_restante",
            )
            .bind(ligne_abonnement_id)
            .fetch_one(&mut *transaction)
            .await?,
        )
    } else if let Some(abonnement_legacy_id) = inscription.abonnement_legacy_id {
        Some(
            sqlx::query_scalar::<_, i32>(
                "UPDATE abonnements_legacy
                 SET seances_restantes = LEAST(seances_total, seances_restantes + 1),
                     etat = CASE WHEN etat = 'epuise' THEN 'actif' ELSE etat END
                 WHERE abonnement_id = $1
                 RETURNING seances_restantes",
            )
            .bind(abonnement_legacy_id)
            .fetch_one(&mut *transaction)
            .await?,
        )
    } else {
        None
    };

    let seance_id = inscription.seance_id;
    let notifications =
        liste_attente::promouvoir_clients(&state.db, &mut transaction, seance_id).await?;
    transaction.commit().await?;
    liste_attente::envoyer_notifications(&state.notifications, notifications);
    if let Err(erreur) = state
        .notifications
        .notifier_annulation_reservation(
            &inscription.nom_client,
            &inscription.activite,
            &inscription.date_seance,
            &inscription.heure_debut,
        )
        .await
    {
        eprintln!("Échec de la notification pour l’annulation de la séance {seance_id} : {erreur}");
    }

    Ok(ReservationAnnulee {
        seance_id,
        seances_restantes,
    })
}

async fn charger_seance(
    base_donnees: &PgPool,
    seance_id: i32,
) -> Result<SeanceAReserver, ReservationErreur> {
    sqlx::query_as::<_, SeanceAReserver>(
        "SELECT s.seance_id,
                cr.type_sport_id,
                s.date,
                s.places_max,
                s.etat,
                s.heure_debut > CURRENT_TIMESTAMP AS est_future,
                EXISTS (
                    SELECT 1 FROM periodes_fermeture AS pf
                    WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
                ) AS periode_fermeture
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         WHERE s.seance_id = $1",
    )
    .bind(seance_id)
    .fetch_optional(base_donnees)
    .await?
    .ok_or(ReservationErreur::SeanceIntrouvable)
}

pub(super) async fn charger_seance_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
) -> Result<SeanceAReserver, ReservationErreur> {
    sqlx::query_as::<_, SeanceAReserver>(
        "SELECT s.seance_id,
                cr.type_sport_id,
                s.date,
                s.places_max,
                s.etat,
                s.heure_debut > CURRENT_TIMESTAMP AS est_future,
                EXISTS (
                    SELECT 1 FROM periodes_fermeture AS pf
                    WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
                ) AS periode_fermeture
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         WHERE s.seance_id = $1
         FOR UPDATE OF s",
    )
    .bind(seance_id)
    .fetch_optional(&mut **transaction)
    .await?
    .ok_or(ReservationErreur::SeanceIntrouvable)
}

pub(super) fn verifier_reservabilite(seance: &SeanceAReserver) -> Result<(), ReservationErreur> {
    if seance.etat == "cancelled" {
        return Err(ReservationErreur::SeanceAnnulee);
    }
    if !seance.est_future {
        return Err(ReservationErreur::SeancePassee);
    }
    if seance.periode_fermeture {
        return Err(ReservationErreur::PeriodeFermeture);
    }
    Ok(())
}

pub(super) async fn chercher_abonnement_disponible(
    base_donnees: &PgPool,
    client_id: i32,
    type_sport_id: i32,
    date_seance: NaiveDate,
    mut transaction: Option<&mut Transaction<'_, Postgres>>,
) -> Result<Option<AbonnementDisponible>, sqlx::Error> {
    if let Some(tx) = transaction.as_mut() {
        let aujourd_hui = crate::services::paiements::date_locale(tx).await?;
        crate::services::abonnements::synchroniser_abonnements_client(tx, client_id, aujourd_hui)
            .await?;
        sqlx::query_as::<_, AbonnementDisponible>(
            "SELECT ac.ligne_abonnement_id, ac.nb_seance_restante
             FROM abonnement_clients AS ac
             JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
             WHERE ac.client_id = $1
               AND a.type_sport_id = $2
               AND ac.statut = 'ACTIF'
               AND ac.date_debut <= $3
               AND ac.date_fin >= $3
               AND ac.nb_seance_restante > 0
             ORDER BY ac.date_fin, ac.ligne_abonnement_id
             LIMIT 1
             FOR UPDATE OF ac",
        )
        .bind(client_id)
        .bind(type_sport_id)
        .bind(date_seance)
        .fetch_optional(&mut ***tx)
        .await
    } else {
        sqlx::query_as::<_, AbonnementDisponible>(
            "SELECT ac.ligne_abonnement_id, ac.nb_seance_restante
             FROM abonnement_clients AS ac
             JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
             WHERE ac.client_id = $1
               AND a.type_sport_id = $2
               AND ac.statut = 'ACTIF'
               AND ac.date_debut <= $3
               AND ac.date_fin >= $3
               AND ac.nb_seance_restante > 0
             ORDER BY ac.date_fin, ac.ligne_abonnement_id
             LIMIT 1",
        )
        .bind(client_id)
        .bind(type_sport_id)
        .bind(date_seance)
        .fetch_optional(base_donnees)
        .await
    }
}

async fn diagnostiquer_abonnement(
    base_donnees: &PgPool,
    client_id: i32,
    type_sport_id: i32,
    date_seance: NaiveDate,
) -> Result<DiagnosticAbonnement, sqlx::Error> {
    sqlx::query_as::<_, DiagnosticAbonnement>(
        "SELECT EXISTS (
                    SELECT 1 FROM abonnement_clients WHERE client_id = $1
                ) AS abonnement_existant,
                EXISTS (
                    SELECT 1
                    FROM abonnement_clients AS ac
                    JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
                    WHERE ac.client_id = $1 AND a.type_sport_id = $2
                ) AS sport_correspondant,
                EXISTS (
                    SELECT 1
                    FROM abonnement_clients AS ac
                    JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
                    WHERE ac.client_id = $1
                      AND a.type_sport_id = $2
                      AND ac.date_fin < $3
                      AND ac.statut IN ('ACTIF', 'TERMINE')
                ) AS expire,
                EXISTS (
                    SELECT 1
                    FROM abonnement_clients AS ac
                    JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
                    WHERE ac.client_id = $1
                      AND a.type_sport_id = $2
                      AND ac.date_debut <= $3
                      AND ac.date_fin >= $3
                      AND ac.nb_seance_restante = 0
                      AND ac.statut IN ('ACTIF', 'TERMINE')
                ) AS epuise",
    )
    .bind(client_id)
    .bind(type_sport_id)
    .bind(date_seance)
    .fetch_one(base_donnees)
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepte_une_seance_avec_place_et_abonnement() {
        assert!(verifier_seance("scheduled", true, false, false, 16, 15).is_ok());
    }

    #[test]
    fn refuse_une_seance_complete() {
        assert!(matches!(
            verifier_seance("scheduled", true, false, false, 16, 16),
            Err(ReservationErreur::SeanceComplete)
        ));
    }

    #[test]
    fn refuse_une_seance_deja_reservee() {
        assert!(matches!(
            verifier_seance("scheduled", true, false, true, 16, 1),
            Err(ReservationErreur::DejaReservee)
        ));
    }

    #[test]
    fn refuse_une_seance_passee_ou_annulee() {
        assert!(matches!(
            verifier_seance("scheduled", false, false, false, 16, 1),
            Err(ReservationErreur::SeancePassee)
        ));
        assert!(matches!(
            verifier_seance("cancelled", true, false, false, 16, 1),
            Err(ReservationErreur::SeanceAnnulee)
        ));
    }

    #[test]
    fn refuse_une_seance_pendant_une_fermeture() {
        assert!(matches!(
            verifier_seance("scheduled", true, true, false, 16, 1),
            Err(ReservationErreur::PeriodeFermeture)
        ));
    }

    #[test]
    fn distingue_absent_expire_epuise_et_mauvais_sport() {
        assert!(matches!(
            erreur_abonnement(&DiagnosticAbonnement {
                abonnement_existant: false,
                sport_correspondant: false,
                expire: false,
                epuise: false
            }),
            ReservationErreur::AbonnementAbsent
        ));
        assert!(matches!(
            erreur_abonnement(&DiagnosticAbonnement {
                abonnement_existant: true,
                sport_correspondant: true,
                expire: true,
                epuise: false
            }),
            ReservationErreur::AbonnementExpire
        ));
        assert!(matches!(
            erreur_abonnement(&DiagnosticAbonnement {
                abonnement_existant: true,
                sport_correspondant: true,
                expire: false,
                epuise: true
            }),
            ReservationErreur::AbonnementEpuise
        ));
        assert!(matches!(
            erreur_abonnement(&DiagnosticAbonnement {
                abonnement_existant: true,
                sport_correspondant: false,
                expire: false,
                epuise: false
            }),
            ReservationErreur::AbonnementInvalide
        ));
    }

    #[tokio::test]
    #[ignore = "requires a disposable PostgreSQL database with all migrations applied"]
    async fn deux_reservations_simultanees_ne_prennent_pas_la_derniere_place() {
        use chrono::{Datelike, Duration, NaiveTime, Utc};
        use sqlx::postgres::PgPoolOptions;

        let database_url = std::env::var("TEST_DATABASE_URL")
            .expect("TEST_DATABASE_URL must point to a disposable migrated database");
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .connect(&database_url)
            .await
            .unwrap();
        let type_sport_id = sqlx::query_scalar::<_, i32>(
            "SELECT type_sport_id FROM type_sports WHERE code = 'aquabike'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let date = Utc::now().date_naive() + Duration::days(30);
        let heure_debut = NaiveTime::from_hms_opt(19, 0, 0).unwrap();
        let heure_fin = NaiveTime::from_hms_opt(20, 0, 0).unwrap();
        let suffix = Utc::now().timestamp_nanos_opt().unwrap();
        let email_a = format!("reservation-test-{suffix}-a@kineline.test");
        let email_b = format!("reservation-test-{suffix}-b@kineline.test");

        let clients = sqlx::query_scalar::<_, i32>(
            "INSERT INTO clients (nom, email)
             VALUES ($1, $2), ($3, $4)
             RETURNING client_id",
        )
        .bind("Test réservation")
        .bind(&email_a)
        .bind("Test réservation")
        .bind(&email_b)
        .fetch_all(&pool)
        .await
        .unwrap();
        let slot_id = sqlx::query_scalar::<_, i32>(
            "INSERT INTO creneaux_recurrents (
                 type_sport_id, jour_iso, heure_debut, heure_fin, places_max
             )
             VALUES ($1, $2, $3, $4, 1)
             RETURNING creneau_recurrent_id",
        )
        .bind(type_sport_id)
        .bind(date.weekday().number_from_monday() as i16)
        .bind(heure_debut)
        .bind(heure_fin)
        .fetch_one(&pool)
        .await
        .unwrap();
        let seance_id = sqlx::query_scalar::<_, i32>(
            "INSERT INTO seances (
                 creneau_recurrent_id, date, heure_debut, heure_fin, places_max, etat
             )
             VALUES (
                 $1, $2,
                 (($2 + $3) AT TIME ZONE 'Europe/Brussels'),
                 (($2 + $4) AT TIME ZONE 'Europe/Brussels'),
                 1, 'scheduled'
             )
             RETURNING seance_id",
        )
        .bind(slot_id)
        .bind(date)
        .bind(heure_debut)
        .bind(heure_fin)
        .fetch_one(&pool)
        .await
        .unwrap();
        let abo_id = sqlx::query_scalar::<_, i32>(
            "INSERT INTO abonnements (nombre_seance, prix, duree, type_sport_id)
             VALUES (2, 0, 30, $1)
             RETURNING abonnement_id",
        )
        .bind(type_sport_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        for client_id in &clients {
            sqlx::query(
                "INSERT INTO abonnement_clients (
                     client_id, abo_id, date_debut, date_fin, nb_seance_restante, statut
                 )
                 VALUES ($1, $2, $3, $3, 2, 'ACTIF')",
            )
            .bind(client_id)
            .bind(abo_id)
            .bind(date)
            .execute(&pool)
            .await
            .unwrap();
        }

        let (premiere, seconde) = tokio::join!(
            reserver_seance(&pool, clients[0], seance_id),
            reserver_seance(&pool, clients[1], seance_id)
        );
        let succes = usize::from(premiere.is_ok()) + usize::from(seconde.is_ok());
        let complet = usize::from(matches!(premiere, Err(ReservationErreur::SeanceComplete)))
            + usize::from(matches!(seconde, Err(ReservationErreur::SeanceComplete)));

        sqlx::query("DELETE FROM inscriptions_seances WHERE seance_id = $1")
            .bind(seance_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM abonnement_clients WHERE abo_id = $1")
            .bind(abo_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM abonnements WHERE abonnement_id = $1")
            .bind(abo_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM seances WHERE seance_id = $1")
            .bind(seance_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM creneaux_recurrents WHERE creneau_recurrent_id = $1")
            .bind(slot_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM clients WHERE client_id = ANY($1)")
            .bind(&clients)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(succes, 1);
        assert_eq!(complet, 1);
    }
}
