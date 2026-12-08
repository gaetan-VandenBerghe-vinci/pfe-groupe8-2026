use axum::{
    Form, Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use chrono::{Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Postgres, Transaction};

use crate::{
    auth::authenticated_client_id,
    models::abonnement::{
        AcheterAbonnementRequest, CheckoutAbonnementResponse, EtatPaiementAbonnementResponse,
        ModePaiementAbonnement, SimulerPaiementAbonnementRequest,
    },
    models::reservation::SimulerPaiementReservationRequest,
    services::reservations::{self, ReservationErreur},
    state::AppState,
};

const MOLLIE_API_URL: &str = "https://api.mollie.com/v2";

#[derive(Debug)]
pub enum PaiementErreur {
    NonAuthentifie,
    RequeteInvalide,
    FormuleIntrouvable,
    FormuleUnitaire,
    LimiteAbonnementsAtteinte,
    FormuleCorrespondance,
    FormuleNeCouvrePasLaSeance,
    ReservationAccueil,
    SeanceIntrouvable,
    SeanceIndisponible,
    SeanceComplete,
    DejaReservee,
    PeriodeFermeture,
    PaiementEnCours,
    PaiementNonConfigure,
    PaiementIntrouvable,
    PaiementMollieIndisponible,
    PaiementMollieInvalide,
    SimulationIndisponible,
    ErreurBase(sqlx::Error),
}

#[derive(Serialize)]
struct ReponseErreur {
    code: &'static str,
    message: &'static str,
}

impl From<sqlx::Error> for PaiementErreur {
    fn from(error: sqlx::Error) -> Self {
        Self::ErreurBase(error)
    }
}

impl IntoResponse for PaiementErreur {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            Self::NonAuthentifie => (
                StatusCode::UNAUTHORIZED,
                "auth_requise",
                "Connectez-vous pour acheter un abonnement.",
            ),
            Self::RequeteInvalide => (
                StatusCode::BAD_REQUEST,
                "requete_invalide",
                "La formule ou la séance demandée est invalide.",
            ),
            Self::FormuleIntrouvable => (
                StatusCode::NOT_FOUND,
                "formule_introuvable",
                "Cette formule n'existe pas.",
            ),
            Self::FormuleUnitaire => (
                StatusCode::BAD_REQUEST,
                "formule_unitaire",
                "Le tarif à l'unité ne peut pas être acheté comme abonnement.",
            ),
            Self::LimiteAbonnementsAtteinte => (
                StatusCode::CONFLICT,
                "limite_abonnements_atteinte",
                "Vous avez déjà atteint la limite de 2 abonnements (1 actif et 1 prévu) pour cette activité.",
            ),
            Self::FormuleCorrespondance => (
                StatusCode::CONFLICT,
                "formule_activite_invalide",
                "Cette formule ne correspond pas à l'activité de la séance.",
            ),
            Self::FormuleNeCouvrePasLaSeance => (
                StatusCode::CONFLICT,
                "formule_ne_couvre_pas_seance",
                "La période de validité de cette formule ne couvre pas cette séance.",
            ),
            Self::ReservationAccueil => (
                StatusCode::CONFLICT,
                "reservation_accueil",
                "Cette activité se réserve uniquement à l'accueil.",
            ),
            Self::SeanceIntrouvable => (
                StatusCode::NOT_FOUND,
                "seance_introuvable",
                "Cette séance n'existe plus.",
            ),
            Self::SeanceIndisponible => (
                StatusCode::CONFLICT,
                "seance_indisponible",
                "Cette séance n'est plus disponible à la réservation.",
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
            Self::PeriodeFermeture => (
                StatusCode::CONFLICT,
                "periode_fermeture",
                "Cette séance tombe pendant une période de fermeture.",
            ),
            Self::PaiementEnCours => (
                StatusCode::CONFLICT,
                "paiement_en_cours",
                "Un paiement est déjà en cours pour cette séance.",
            ),
            Self::PaiementNonConfigure => (
                StatusCode::SERVICE_UNAVAILABLE,
                "paiement_non_configure",
                "Le paiement en ligne n'est pas encore configuré.",
            ),
            Self::PaiementIntrouvable => (
                StatusCode::NOT_FOUND,
                "paiement_introuvable",
                "Ce paiement n'existe pas.",
            ),
            Self::PaiementMollieIndisponible => (
                StatusCode::BAD_GATEWAY,
                "paiement_indisponible",
                "Le service de paiement est momentanément indisponible.",
            ),
            Self::PaiementMollieInvalide => (
                StatusCode::BAD_GATEWAY,
                "paiement_invalide",
                "La réponse du service de paiement est invalide.",
            ),
            Self::SimulationIndisponible => (
                StatusCode::SERVICE_UNAVAILABLE,
                "simulation_indisponible",
                "La simulation de paiement est uniquement disponible en développement.",
            ),
            Self::ErreurBase(error) => {
                eprintln!("Erreur SQL dans la gestion des paiements: {error}");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "erreur_interne",
                    "Le paiement n'a pas pu être traité.",
                )
            }
        };
        (status, Json(ReponseErreur { code, message })).into_response()
    }
}

#[derive(FromRow)]
struct FormuleAchat {
    abonnement_id: i32,
    nombre_seance: i32,
    prix_centimes: i32,
    duree_jours: i32,
    type_sport_id: i32,
    code_activite: String,
}

#[derive(FromRow)]
struct SeanceAchat {
    date: NaiveDate,
    type_sport_id: i32,
    code_activite: String,
    etat: String,
    est_future: bool,
    places_max: i32,
    places_prises: i64,
    periode_fermeture: bool,
    deja_reservee: bool,
}

#[derive(FromRow)]
struct PaiementAbonnement {
    paiement_abonnement_id: i64,
    client_id: i32,
    abonnement_id: i32,
    seance_id: i32,
    prix_centimes: i32,
    mollie_payment_id: Option<String>,
    statut: String,
    ligne_abonnement_id: Option<i32>,
    reservation_effectuee: Option<bool>,
    reservation_erreur: Option<String>,
    activite: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MollieCreateRequest {
    amount: MontantMollie,
    description: String,
    redirect_url: String,
    webhook_url: String,
    locale: &'static str,
    metadata: MetadataMollie,
}

#[derive(Serialize, Deserialize)]
struct MontantMollie {
    currency: String,
    value: String,
}

#[derive(Serialize)]
struct MetadataMollie {
    paiement_abonnement_id: i64,
}

#[derive(Deserialize)]
struct PaiementMollie {
    id: String,
    status: String,
    amount: MontantMollie,
    #[serde(rename = "_links")]
    links: Option<LienMollie>,
}

#[derive(Deserialize)]
struct LienMollie {
    checkout: Option<LienCheckout>,
}

#[derive(Deserialize)]
struct LienCheckout {
    href: String,
}

#[derive(Deserialize)]
pub struct WebhookMollie {
    id: String,
}

pub async fn creer_checkout(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(requete): Json<AcheterAbonnementRequest>,
) -> Result<(StatusCode, Json<CheckoutAbonnementResponse>), PaiementErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| PaiementErreur::NonAuthentifie)?;
    if requete.abonnement_id <= 0 || requete.seance_id <= 0 {
        return Err(PaiementErreur::RequeteInvalide);
    }
    let api_key = state
        .mollie_api_key
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .ok_or(PaiementErreur::PaiementNonConfigure)?;
    let webhook_url = state
        .mollie_webhook_url
        .as_deref()
        .filter(|value| value.starts_with("https://"))
        .ok_or(PaiementErreur::PaiementNonConfigure)?;
    let return_url = state
        .mollie_return_url
        .as_deref()
        .filter(|value| value.starts_with("http://") || value.starts_with("https://"))
        .ok_or(PaiementErreur::PaiementNonConfigure)?;

    let preparation = preparer_paiement(&state, client_id, &requete, false, None).await?;
    if let Some(checkout_url) = preparation.checkout_url {
        return Ok((
            StatusCode::OK,
            Json(CheckoutAbonnementResponse {
                paiement_abonnement_id: preparation.paiement_abonnement_id,
                checkout_url,
            }),
        ));
    }

    let paiement_abonnement_id = preparation.paiement_abonnement_id;
    let create_request = MollieCreateRequest {
        amount: MontantMollie {
            currency: "EUR".to_owned(),
            value: montant_euros(preparation.prix_centimes),
        },
        description: format!("Abonnement Kineline #{paiement_abonnement_id}"),
        redirect_url: url_retour(return_url, paiement_abonnement_id),
        webhook_url: webhook_url.to_owned(),
        locale: "fr_BE",
        metadata: MetadataMollie {
            paiement_abonnement_id,
        },
    };

    let paiement_mollie = match creer_paiement_mollie(api_key, &create_request).await {
        Ok(paiement) => paiement,
        Err(error) => {
            let _ = sqlx::query(
                "UPDATE paiements_abonnements
                 SET statut = 'echoue', date_modification = CURRENT_TIMESTAMP
                 WHERE paiement_abonnement_id = $1",
            )
            .bind(paiement_abonnement_id)
            .execute(&state.db)
            .await;
            return Err(error);
        }
    };
    let checkout_url = paiement_mollie
        .links
        .as_ref()
        .and_then(|links| links.checkout.as_ref())
        .map(|checkout| checkout.href.clone())
        .filter(|url| url.starts_with("https://"))
        .ok_or(PaiementErreur::PaiementMollieInvalide)?;

    if !identifiant_mollie_valide(&paiement_mollie.id)
        || paiement_mollie.amount.currency != "EUR"
        || montant_centimes(&paiement_mollie.amount.value) != Some(preparation.prix_centimes)
    {
        return Err(PaiementErreur::PaiementMollieInvalide);
    }

    sqlx::query(
        "UPDATE paiements_abonnements
         SET mollie_payment_id = $2,
             checkout_url = $3,
             date_modification = CURRENT_TIMESTAMP
         WHERE paiement_abonnement_id = $1",
    )
    .bind(paiement_abonnement_id)
    .bind(paiement_mollie.id)
    .bind(&checkout_url)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(CheckoutAbonnementResponse {
            paiement_abonnement_id,
            checkout_url,
        }),
    ))
}

pub async fn simuler_paiement(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(requete): Json<SimulerPaiementAbonnementRequest>,
) -> Result<Json<EtatPaiementAbonnementResponse>, PaiementErreur> {
    if !cfg!(debug_assertions) {
        return Err(PaiementErreur::SimulationIndisponible);
    }
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| PaiementErreur::NonAuthentifie)?;
    let (mode, statut_paiement, statut_paiement_abonnement) = match requete.mode_paiement {
        ModePaiementAbonnement::EnLigne => ("en_ligne", "regle", "paye"),
        ModePaiementAbonnement::CashComptoir => {
            ("cash_comptoir", "a_regler", "en_attente_comptoir")
        }
    };
    let achat = AcheterAbonnementRequest {
        abonnement_id: requete.abonnement_id,
        seance_id: requete.seance_id,
    };
    let preparation = preparer_paiement(&state, client_id, &achat, true, Some(mode)).await?;
    activer_paiement_simule(
        &state,
        client_id,
        preparation.paiement_abonnement_id,
        statut_paiement_abonnement,
        statut_paiement,
    )
    .await?;
    let paiement =
        charger_paiement_client(&state, preparation.paiement_abonnement_id, client_id).await?;
    Ok(Json(EtatPaiementAbonnementResponse {
        statut: paiement.statut,
        reservation_effectuee: paiement.reservation_effectuee,
        code_erreur: paiement.reservation_erreur,
        activite: paiement.activite,
    }))
}

pub async fn simuler_paiement_reservation(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(requete): Json<SimulerPaiementReservationRequest>,
) -> Result<StatusCode, PaiementErreur> {
    if !cfg!(debug_assertions) {
        return Err(PaiementErreur::SimulationIndisponible);
    }

    let (client_id, empreinte) = match requete.jeton.as_deref() {
        Some(jeton) => (
            None,
            Some(
                reservations::empreinte_jeton(jeton)
                    .map_err(|_| PaiementErreur::PaiementIntrouvable)?,
            ),
        ),
        None => (
            Some(
                authenticated_client_id(&headers, &state.jwt_secret)
                    .map_err(|_| PaiementErreur::NonAuthentifie)?,
            ),
            None,
        ),
    };
    let resultat = sqlx::query(
        "UPDATE inscriptions_seances AS i
         SET paiement_effectue = TRUE
         WHERE i.inscription_seance_id = $1
           AND (i.client_reservant_id = $2 OR i.empreinte_annulation = $3)
           AND i.date_annulation IS NULL
           AND i.ligne_abonnement_id IS NULL AND i.abonnement_id IS NULL
           AND i.inscription_principale_id IS NULL
           AND NOT EXISTS (
               SELECT 1 FROM inscriptions_seances AS accompagnant
               WHERE accompagnant.inscription_principale_id = i.inscription_seance_id
           )",
    )
    .bind(requete.inscription_seance_id)
    .bind(client_id)
    .bind(empreinte.as_ref().map(|valeur| valeur.as_slice()))
    .execute(&state.db)
    .await?;

    if resultat.rows_affected() != 1 {
        return Err(PaiementErreur::PaiementIntrouvable);
    }
    Ok(StatusCode::NO_CONTENT)
}

struct PreparationPaiement {
    paiement_abonnement_id: i64,
    prix_centimes: i32,
    checkout_url: Option<String>,
}

async fn preparer_paiement(
    state: &AppState,
    client_id: i32,
    requete: &AcheterAbonnementRequest,
    simulation: bool,
    mode_paiement: Option<&str>,
) -> Result<PreparationPaiement, PaiementErreur> {
    if requete.abonnement_id <= 0 || requete.seance_id <= 0 {
        return Err(PaiementErreur::RequeteInvalide);
    }
    let mut transaction = state.db.begin().await?;
    let client_existant = sqlx::query_scalar::<_, i32>(
        "SELECT client_id FROM clients WHERE client_id = $1 FOR UPDATE",
    )
    .bind(client_id)
    .fetch_optional(&mut *transaction)
    .await?;
    if client_existant.is_none() {
        return Err(PaiementErreur::NonAuthentifie);
    }

    let aujourd_hui = date_locale(&mut transaction).await?;
    let formule = sqlx::query_as::<_, FormuleAchat>(
        "SELECT a.abonnement_id,
                a.nombre_seance,
                (a.prix * 100)::INTEGER AS prix_centimes,
                a.duree AS duree_jours,
                a.type_sport_id,
                ts.code AS code_activite
         FROM abonnements AS a
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         WHERE a.abonnement_id = $1
         FOR SHARE OF a",
    )
    .bind(requete.abonnement_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(PaiementErreur::FormuleIntrouvable)?;
    if formule.nombre_seance <= 1 {
        return Err(PaiementErreur::FormuleUnitaire);
    }
    if aujourd_hui >= NaiveDate::from_ymd_opt(2027, 2, 1).expect("date fixe valide")
        && matches!(formule.code_activite.as_str(), "aquagym" | "aquapower")
    {
        return Err(PaiementErreur::ReservationAccueil);
    }

    let seance = sqlx::query_as::<_, SeanceAchat>(
        "SELECT s.date,
                ts.type_sport_id,
                ts.code AS code_activite,
                s.etat,
                s.heure_debut > CURRENT_TIMESTAMP AS est_future,
                s.places_max,
                (
                    SELECT COUNT(*)
                    FROM inscriptions_seances AS i
                    WHERE i.seance_id = s.seance_id
                      AND i.date_annulation IS NULL
                ) AS places_prises,
                EXISTS (
                    SELECT 1 FROM periodes_fermeture AS pf
                    WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
                ) AS periode_fermeture,
                EXISTS (
                    SELECT 1 FROM inscriptions_seances AS i
                    WHERE i.seance_id = s.seance_id
                      AND i.client_id = $2
                      AND i.date_annulation IS NULL
                ) AS deja_reservee
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE s.seance_id = $1
         FOR SHARE OF s",
    )
    .bind(requete.seance_id)
    .bind(client_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(PaiementErreur::SeanceIntrouvable)?;

    if seance.type_sport_id != formule.type_sport_id {
        return Err(PaiementErreur::FormuleCorrespondance);
    }
    if matches!(seance.code_activite.as_str(), "aquagym" | "aquapower")
        && aujourd_hui >= NaiveDate::from_ymd_opt(2027, 2, 1).expect("date fixe valide")
    {
        return Err(PaiementErreur::ReservationAccueil);
    }
    verifier_seance(&seance)?;

    let dates_abonnements_existants = sqlx::query_scalar::<_, NaiveDate>(
        "SELECT ac.date_fin
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         WHERE ac.client_id = $1
           AND a.type_sport_id = $2
           AND ac.statut = 'ACTIF'
           AND ac.nb_seance_restante > 0
           AND ac.date_fin >= $3
         ORDER BY ac.date_fin
         FOR UPDATE OF ac",
    )
    .bind(client_id)
    .bind(formule.type_sport_id)
    .bind(aujourd_hui)
    .fetch_all(&mut *transaction)
    .await?;

    let date_debut = dates_abonnements_existants
        .into_iter()
        .max()
        .map(|date_fin| date_fin + Duration::days(1))
        .unwrap_or(aujourd_hui);
    let date_fin = date_debut + Duration::days(i64::from(formule.duree_jours));
    if seance.date < date_debut || seance.date > date_fin {
        return Err(PaiementErreur::FormuleNeCouvrePasLaSeance);
    }

    let paiement_en_attente = sqlx::query_as::<_, (i64, i32, Option<String>)>(
        "SELECT paiement_abonnement_id, abonnement_id, checkout_url
         FROM paiements_abonnements
         WHERE client_id = $1 AND seance_id = $2 AND statut = 'en_attente'
         ORDER BY date_creation DESC
         LIMIT 1
         FOR UPDATE",
    )
    .bind(client_id)
    .bind(requete.seance_id)
    .fetch_optional(&mut *transaction)
    .await?;
    if let Some((id, abonnement_id, checkout_url)) = paiement_en_attente {
        match (
            simulation,
            abonnement_id == formule.abonnement_id,
            checkout_url,
        ) {
            (true, _, _) => return Err(PaiementErreur::PaiementEnCours),
            (false, true, Some(checkout_url)) if checkout_url.starts_with("https://") => {
                transaction.commit().await?;
                return Ok(PreparationPaiement {
                    paiement_abonnement_id: id,
                    prix_centimes: formule.prix_centimes,
                    checkout_url: Some(checkout_url),
                });
            }
            _ => return Err(PaiementErreur::PaiementEnCours),
        }
    }

    let paiement_abonnement_id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO paiements_abonnements (
             client_id, abonnement_id, seance_id, prix_centimes
         )
         VALUES ($1, $2, $3, $4)
         RETURNING paiement_abonnement_id",
    )
    .bind(client_id)
    .bind(formule.abonnement_id)
    .bind(requete.seance_id)
    .bind(formule.prix_centimes)
    .fetch_one(&mut *transaction)
    .await?;
    if let Some(mode_paiement) = mode_paiement {
        sqlx::query(
            "UPDATE paiements_abonnements
             SET mode_paiement = $2
             WHERE paiement_abonnement_id = $1",
        )
        .bind(paiement_abonnement_id)
        .bind(mode_paiement)
        .execute(&mut *transaction)
        .await?;
    }
    transaction.commit().await?;

    Ok(PreparationPaiement {
        paiement_abonnement_id,
        prix_centimes: formule.prix_centimes,
        checkout_url: None,
    })
}

pub async fn obtenir_etat_paiement(
    State(state): State<AppState>,
    Path(paiement_abonnement_id): Path<i64>,
    headers: axum::http::HeaderMap,
) -> Result<Json<EtatPaiementAbonnementResponse>, PaiementErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| PaiementErreur::NonAuthentifie)?;
    let paiement = charger_paiement_client(&state, paiement_abonnement_id, client_id).await?;

    match paiement.mollie_payment_id.as_deref() {
        Some(payment_id)
            if paiement.statut == "en_attente" || paiement.reservation_effectuee.is_none() =>
        {
            let api_key = state
                .mollie_api_key
                .as_deref()
                .ok_or(PaiementErreur::PaiementNonConfigure)?;
            let paiement_mollie = lire_paiement_mollie(api_key, payment_id).await?;
            synchroniser_paiement(&state, paiement_mollie).await?;
        }
        _ => {}
    }

    let paiement = charger_paiement_client(&state, paiement_abonnement_id, client_id).await?;
    Ok(Json(EtatPaiementAbonnementResponse {
        statut: paiement.statut,
        reservation_effectuee: paiement.reservation_effectuee,
        code_erreur: paiement.reservation_erreur,
        activite: paiement.activite,
    }))
}

pub async fn webhook_mollie(
    State(state): State<AppState>,
    Form(webhook): Form<WebhookMollie>,
) -> Result<StatusCode, PaiementErreur> {
    if !identifiant_mollie_valide(&webhook.id) {
        return Ok(StatusCode::OK);
    }

    let paiement_existant = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (
             SELECT 1 FROM paiements_abonnements WHERE mollie_payment_id = $1
         )",
    )
    .bind(&webhook.id)
    .fetch_one(&state.db)
    .await?;
    if !paiement_existant {
        return Ok(StatusCode::OK);
    }

    let api_key = state
        .mollie_api_key
        .as_deref()
        .ok_or(PaiementErreur::PaiementNonConfigure)?;
    let paiement_mollie = lire_paiement_mollie(api_key, &webhook.id).await?;
    synchroniser_paiement(&state, paiement_mollie).await?;
    Ok(StatusCode::OK)
}

async fn charger_paiement_client(
    state: &AppState,
    paiement_abonnement_id: i64,
    client_id: i32,
) -> Result<PaiementAbonnement, PaiementErreur> {
    sqlx::query_as::<_, PaiementAbonnement>(
        "SELECT p.paiement_abonnement_id,
                p.client_id,
                p.abonnement_id,
                p.seance_id,
                p.prix_centimes,
                p.mollie_payment_id,
                p.statut,
                p.ligne_abonnement_id,
                p.reservation_effectuee,
                p.reservation_erreur,
                ts.code AS activite
         FROM paiements_abonnements AS p
         JOIN abonnements AS a ON a.abonnement_id = p.abonnement_id
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         WHERE p.paiement_abonnement_id = $1
           AND p.client_id = $2",
    )
    .bind(paiement_abonnement_id)
    .bind(client_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(PaiementErreur::PaiementIntrouvable)
}

async fn creer_paiement_mollie(
    api_key: &str,
    request: &MollieCreateRequest,
) -> Result<PaiementMollie, PaiementErreur> {
    let response = reqwest::Client::new()
        .post(format!("{MOLLIE_API_URL}/payments"))
        .bearer_auth(api_key)
        .json(request)
        .send()
        .await
        .map_err(|error| {
            eprintln!("Erreur de connexion à Mollie: {error}");
            PaiementErreur::PaiementMollieIndisponible
        })?;
    let response = response.error_for_status().map_err(|error| {
        eprintln!("Mollie a refusé la création du paiement: {error}");
        PaiementErreur::PaiementMollieIndisponible
    })?;
    response.json::<PaiementMollie>().await.map_err(|error| {
        eprintln!("Réponse de création Mollie invalide: {error}");
        PaiementErreur::PaiementMollieInvalide
    })
}

async fn lire_paiement_mollie(
    api_key: &str,
    payment_id: &str,
) -> Result<PaiementMollie, PaiementErreur> {
    if !identifiant_mollie_valide(payment_id) {
        return Err(PaiementErreur::PaiementMollieInvalide);
    }
    let response = reqwest::Client::new()
        .get(format!("{MOLLIE_API_URL}/payments/{payment_id}"))
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|error| {
            eprintln!("Erreur de lecture du paiement Mollie: {error}");
            PaiementErreur::PaiementMollieIndisponible
        })?;
    let response = response.error_for_status().map_err(|error| {
        eprintln!("Mollie n'a pas pu lire le paiement: {error}");
        PaiementErreur::PaiementMollieIndisponible
    })?;
    response.json::<PaiementMollie>().await.map_err(|error| {
        eprintln!("Réponse de lecture Mollie invalide: {error}");
        PaiementErreur::PaiementMollieInvalide
    })
}

async fn synchroniser_paiement(
    state: &AppState,
    paiement_mollie: PaiementMollie,
) -> Result<(), PaiementErreur> {
    let mut transaction = state.db.begin().await?;
    let Some(paiement) = sqlx::query_as::<_, PaiementAbonnement>(
        "SELECT p.paiement_abonnement_id,
                p.client_id,
                p.abonnement_id,
                p.seance_id,
                p.prix_centimes,
                p.mollie_payment_id,
                p.statut,
                p.ligne_abonnement_id,
                p.reservation_effectuee,
                p.reservation_erreur,
                ts.code AS activite
         FROM paiements_abonnements AS p
         JOIN abonnements AS a ON a.abonnement_id = p.abonnement_id
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         WHERE p.mollie_payment_id = $1
         FOR UPDATE OF p",
    )
    .bind(&paiement_mollie.id)
    .fetch_optional(&mut *transaction)
    .await?
    else {
        return Ok(());
    };
    if paiement_mollie.amount.currency != "EUR"
        || montant_centimes(&paiement_mollie.amount.value) != Some(paiement.prix_centimes)
    {
        return Err(PaiementErreur::PaiementMollieInvalide);
    }

    if paiement_mollie.status == "paid" && paiement.ligne_abonnement_id.is_none() {
        let ligne_abonnement_id =
            creer_ligne_abonnement(&mut transaction, &paiement, "regle").await?;
        sqlx::query(
            "UPDATE paiements_abonnements
             SET statut = 'paye',
                 ligne_abonnement_id = $2,
                 date_modification = CURRENT_TIMESTAMP
             WHERE paiement_abonnement_id = $1",
        )
        .bind(paiement.paiement_abonnement_id)
        .bind(ligne_abonnement_id)
        .execute(&mut *transaction)
        .await?;
    } else if paiement.statut != "paye" {
        sqlx::query(
            "UPDATE paiements_abonnements
             SET statut = $2,
                 date_modification = CURRENT_TIMESTAMP
             WHERE paiement_abonnement_id = $1",
        )
        .bind(paiement.paiement_abonnement_id)
        .bind(statut_interne(&paiement_mollie.status))
        .execute(&mut *transaction)
        .await?;
    }
    transaction.commit().await?;

    if paiement_mollie.status == "paid" {
        finaliser_reservation(state, paiement).await?;
    }
    Ok(())
}

async fn activer_paiement_simule(
    state: &AppState,
    client_id: i32,
    paiement_abonnement_id: i64,
    statut_paiement_abonnement: &str,
    statut_paiement: &str,
) -> Result<(), PaiementErreur> {
    let mut transaction = state.db.begin().await?;
    let paiement = sqlx::query_as::<_, PaiementAbonnement>(
        "SELECT p.paiement_abonnement_id,
                p.client_id,
                p.abonnement_id,
                p.seance_id,
                p.prix_centimes,
                p.mollie_payment_id,
                p.statut,
                p.ligne_abonnement_id,
                p.reservation_effectuee,
                p.reservation_erreur,
                ts.code AS activite
         FROM paiements_abonnements AS p
         JOIN abonnements AS a ON a.abonnement_id = p.abonnement_id
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         WHERE p.paiement_abonnement_id = $1 AND p.client_id = $2
         FOR UPDATE OF p",
    )
    .bind(paiement_abonnement_id)
    .bind(client_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(PaiementErreur::PaiementIntrouvable)?;
    if paiement.statut != "en_attente" || paiement.ligne_abonnement_id.is_some() {
        return Err(PaiementErreur::PaiementEnCours);
    }

    let ligne_abonnement_id =
        creer_ligne_abonnement(&mut transaction, &paiement, statut_paiement).await?;
    sqlx::query(
        "UPDATE paiements_abonnements
         SET statut = $3,
             ligne_abonnement_id = $2,
             date_modification = CURRENT_TIMESTAMP
         WHERE paiement_abonnement_id = $1",
    )
    .bind(paiement_abonnement_id)
    .bind(ligne_abonnement_id)
    .bind(statut_paiement_abonnement)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;

    finaliser_reservation(
        state,
        charger_paiement_client(state, paiement_abonnement_id, client_id).await?,
    )
    .await
}

async fn creer_ligne_abonnement(
    transaction: &mut Transaction<'_, Postgres>,
    paiement: &PaiementAbonnement,
    statut_paiement: &str,
) -> Result<i32, PaiementErreur> {
    let formule = sqlx::query_as::<_, FormuleAchat>(
        "SELECT a.abonnement_id,
                a.nombre_seance,
                (a.prix * 100)::INTEGER AS prix_centimes,
                a.duree AS duree_jours,
                a.type_sport_id,
                ts.code AS code_activite
         FROM abonnements AS a
         JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id
         WHERE a.abonnement_id = $1
         FOR SHARE OF a",
    )
    .bind(paiement.abonnement_id)
    .fetch_one(&mut **transaction)
    .await?;
    let aujourd_hui = date_locale(transaction).await?;
    let date_fin_active = sqlx::query_scalar::<_, Option<NaiveDate>>(
        "SELECT MAX(ac.date_fin)
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         WHERE ac.client_id = $1
           AND a.type_sport_id = $2
           AND ac.statut = 'ACTIF'
           AND ac.nb_seance_restante > 0
           AND ac.date_fin >= $3",
    )
    .bind(paiement.client_id)
    .bind(formule.type_sport_id)
    .bind(aujourd_hui)
    .fetch_one(&mut **transaction)
    .await?;
    let date_debut = date_fin_active
        .map(|date_fin| date_fin + Duration::days(1))
        .unwrap_or(aujourd_hui);
    let date_fin = date_debut + Duration::days(i64::from(formule.duree_jours));

    Ok(sqlx::query_scalar::<_, i32>(
        "INSERT INTO abonnement_clients (
             client_id, abo_id, date_debut, date_fin, nb_seance_restante,
             statut, status_paiement
         )
         VALUES ($1, $2, $3, $4, $5, 'ACTIF', $6)
         RETURNING ligne_abonnement_id",
    )
    .bind(paiement.client_id)
    .bind(formule.abonnement_id)
    .bind(date_debut)
    .bind(date_fin)
    .bind(formule.nombre_seance)
    .bind(statut_paiement)
    .fetch_one(&mut **transaction)
    .await?)
}

async fn finaliser_reservation(
    state: &AppState,
    paiement: PaiementAbonnement,
) -> Result<(), PaiementErreur> {
    if paiement.reservation_effectuee.is_some() {
        return Ok(());
    }

    let result =
        reservations::reserver_seance(&state.db, paiement.client_id, paiement.seance_id).await;
    let (reservation_effectuee, reservation_erreur) = match result {
        Ok(_) => (true, None),
        Err(ReservationErreur::ErreurBase(error)) => {
            return Err(PaiementErreur::ErreurBase(error));
        }
        Err(ReservationErreur::DejaReservee) => {
            let existe = sqlx::query_scalar::<_, bool>(
                "SELECT EXISTS (
                     SELECT 1 FROM inscriptions_seances
                     WHERE seance_id = $1 AND client_id = $2
                       AND date_annulation IS NULL
                 )",
            )
            .bind(paiement.seance_id)
            .bind(paiement.client_id)
            .fetch_one(&state.db)
            .await?;
            (existe, (!existe).then_some("deja_reservee"))
        }
        Err(error) => (false, Some(code_erreur_reservation(&error))),
    };

    sqlx::query(
        "UPDATE paiements_abonnements
         SET reservation_effectuee = $2,
             reservation_erreur = $3,
             date_modification = CURRENT_TIMESTAMP
         WHERE paiement_abonnement_id = $1",
    )
    .bind(paiement.paiement_abonnement_id)
    .bind(reservation_effectuee)
    .bind(reservation_erreur)
    .execute(&state.db)
    .await?;
    Ok(())
}

fn verifier_seance(seance: &SeanceAchat) -> Result<(), PaiementErreur> {
    if seance.etat != "scheduled" || !seance.est_future {
        return Err(PaiementErreur::SeanceIndisponible);
    }
    if seance.periode_fermeture {
        return Err(PaiementErreur::PeriodeFermeture);
    }
    if seance.deja_reservee {
        return Err(PaiementErreur::DejaReservee);
    }
    if i64::from(seance.places_max) <= seance.places_prises {
        return Err(PaiementErreur::SeanceComplete);
    }
    Ok(())
}

fn code_erreur_reservation(error: &ReservationErreur) -> &'static str {
    match error {
        ReservationErreur::ReservationAccueil => "reservation_accueil",
        ReservationErreur::SeanceIntrouvable => "seance_introuvable",
        ReservationErreur::SeanceAnnulee | ReservationErreur::SeancePassee => "seance_indisponible",
        ReservationErreur::SeanceComplete => "seance_complete",
        ReservationErreur::DejaReservee => "deja_reservee",
        ReservationErreur::PeriodeFermeture => "periode_fermeture",
        ReservationErreur::AbonnementAbsent => "abonnement_absent",
        ReservationErreur::AbonnementExpire => "abonnement_expire",
        ReservationErreur::AbonnementEpuise => "abonnement_epuise",
        ReservationErreur::AbonnementInvalide => "abonnement_invalide",
        ReservationErreur::AbonnementUtilisable => "abonnement_utilisable",
        ReservationErreur::CoordonneesInvitesInvalides => "coordonnees_invite_invalides",
        ReservationErreur::LienAnnulationInvalide => "lien_annulation_invalide",
        ReservationErreur::InscriptionIntrouvable => "inscription_introuvable",
        ReservationErreur::NonAuthentifie => "auth_requise",
        ReservationErreur::FiltresInvalides => "requete_invalide",
        ReservationErreur::AnnulationTropTard => "annulation_trop_tard",
        ReservationErreur::ErreurBase(_)
        | ReservationErreur::ErreurJeton
        | ReservationErreur::SeanceDisponible
        | ReservationErreur::DejaEnAttente
        | ReservationErreur::AttenteIntrouvable
        | ReservationErreur::TarifUnitaireRequis
        | ReservationErreur::TarifUnitaireModifie
        | ReservationErreur::PlacesDuoInsuffisantes
        | ReservationErreur::TarifUnitaireIndisponible
        | ReservationErreur::NomAccompagnantInvalide => "erreur_interne",
    }
}

fn statut_interne(statut_mollie: &str) -> &'static str {
    match statut_mollie {
        "paid" => "paye",
        "failed" => "echoue",
        "canceled" => "annule",
        "expired" => "expire",
        _ => "en_attente",
    }
}

fn montant_euros(centimes: i32) -> String {
    format!("{}.{:02}", centimes / 100, centimes % 100)
}

fn montant_centimes(montant: &str) -> Option<i32> {
    let (euros, centimes) = montant.split_once('.')?;
    if centimes.len() != 2 || !euros.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let euros = euros.parse::<i32>().ok()?;
    let centimes = centimes.parse::<i32>().ok()?;
    euros.checked_mul(100)?.checked_add(centimes)
}

fn identifiant_mollie_valide(payment_id: &str) -> bool {
    payment_id.strip_prefix("tr_").is_some_and(|suffix| {
        !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_alphanumeric())
    })
}

fn url_retour(base: &str, paiement_abonnement_id: i64) -> String {
    let separator = if base.contains('?') { '&' } else { '?' };
    format!("{base}{separator}commande_id={paiement_abonnement_id}")
}

pub(crate) async fn date_locale(
    transaction: &mut Transaction<'_, Postgres>,
) -> Result<NaiveDate, sqlx::Error> {
    sqlx::query_scalar::<_, NaiveDate>(
        "SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date",
    )
    .fetch_one(&mut **transaction)
    .await
}

#[cfg(test)]
mod tests {
    use super::{
        PaiementErreur, creer_checkout, identifiant_mollie_valide, montant_centimes, montant_euros,
        simuler_paiement, statut_interne,
    };
    use crate::{
        models::abonnement::{
            AcheterAbonnementRequest, ModePaiementAbonnement, SimulerPaiementAbonnementRequest,
        },
        state::AppState,
    };
    use axum::{Json, extract::State, http::HeaderMap};
    use sqlx::postgres::PgPoolOptions;

    #[test]
    fn convertit_les_montants_sans_flottants() {
        assert_eq!(montant_euros(10_750), "107.50");
        assert_eq!(montant_centimes("107.50"), Some(10_750));
        assert_eq!(montant_centimes("107.5"), None);
        assert_eq!(montant_centimes("x.50"), None);
    }

    #[test]
    fn ne_fait_confiance_qu_aux_statuts_mollie_connus() {
        assert_eq!(statut_interne("paid"), "paye");
        assert_eq!(statut_interne("canceled"), "annule");
        assert_eq!(statut_interne("unknown"), "en_attente");
    }

    #[test]
    fn valide_la_forme_des_identifiants_mollie() {
        assert!(identifiant_mollie_valide("tr_5B8cwPMGnU"));
        assert!(!identifiant_mollie_valide("tr_"));
        assert!(!identifiant_mollie_valide("https://example.test"));
    }

    #[tokio::test]
    async fn checkout_refuse_une_requete_sans_jwt() {
        let state = AppState {
            db: PgPoolOptions::new()
                .connect_lazy("postgres://test:test@127.0.0.1/test")
                .unwrap(),
            jwt_secret: "test-secret-with-at-least-32-bytes".to_owned(),
            notifications:
                crate::services::notifications::ServiceNotifications::depuis_configuration()
                    .unwrap(),
            mollie_api_key: None,
            mollie_webhook_url: None,
            mollie_return_url: None,
        };
        let result = creer_checkout(
            State(state),
            HeaderMap::new(),
            Json(AcheterAbonnementRequest {
                abonnement_id: 1,
                seance_id: 1,
            }),
        )
        .await;

        assert!(matches!(result, Err(PaiementErreur::NonAuthentifie)));
    }

    #[tokio::test]
    async fn simulation_refuse_une_requete_sans_jwt() {
        let state = AppState {
            db: PgPoolOptions::new()
                .connect_lazy("postgres://test:test@127.0.0.1/test")
                .unwrap(),
            jwt_secret: "test-secret-with-at-least-32-bytes".to_owned(),
            notifications:
                crate::services::notifications::ServiceNotifications::depuis_configuration()
                    .unwrap(),
            mollie_api_key: None,
            mollie_webhook_url: None,
            mollie_return_url: None,
        };
        let result = simuler_paiement(
            State(state),
            HeaderMap::new(),
            Json(SimulerPaiementAbonnementRequest {
                abonnement_id: 7,
                seance_id: 44,
                mode_paiement: ModePaiementAbonnement::EnLigne,
            }),
        )
        .await;

        assert!(matches!(result, Err(PaiementErreur::NonAuthentifie)));
    }
}
