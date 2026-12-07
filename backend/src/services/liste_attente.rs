use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool, Postgres, Transaction};

use super::{
    notifications::ServiceNotifications,
    reservations::{
        ReservationErreur, charger_seance_transaction, chercher_abonnement_disponible,
        debiter_credit, inserer_inscription_client, lire_tarif_unitaire,
        reservation_en_ligne_autorisee, verifier_reservabilite,
    },
};
use crate::{auth::authenticated_client_id, state::AppState};

#[derive(Serialize, FromRow)]
pub struct AttenteSeance {
    seance_id: i32,
    activite: String,
    date: NaiveDate,
    heure_debut: String,
    heure_fin: String,
}

#[derive(Deserialize)]
pub struct DemandeAttente {
    tarif_accepte_centimes: Option<i32>,
}

pub async fn lister_attentes_client(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<AttenteSeance>>, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let attentes = sqlx::query_as(
        "SELECT s.seance_id, ts.code AS activite, s.date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin
         FROM liste_attente_seances AS la
         JOIN seances AS s ON s.seance_id = la.seance_id
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE la.client_id = $1 AND s.etat = 'scheduled'
           AND s.heure_debut > statement_timestamp()
           AND (ts.code NOT IN ('aquagym', 'aquapower')
                OR (statement_timestamp() AT TIME ZONE 'Europe/Brussels')::date < DATE '2027-02-01')
         ORDER BY s.heure_debut, s.seance_id",
    )
    .bind(client_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(attentes))
}

pub async fn rejoindre_liste_attente(
    State(state): State<AppState>,
    Path(seance_id): Path<i32>,
    headers: HeaderMap,
    Json(demande): Json<DemandeAttente>,
) -> Result<StatusCode, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let mut transaction = state.db.begin().await?;
    let seance = charger_seance_transaction(&mut transaction, seance_id).await?;
    verifier_reservabilite(&seance)?;
    if !reservation_en_ligne_autorisee(&mut transaction, seance.type_sport_id).await? {
        return Err(ReservationErreur::ReservationAccueil);
    }

    let (deja_inscrit, places_prises): (bool, i64) = sqlx::query_as(
        "SELECT COALESCE(bool_or(client_id = $2 OR
                     email_invite = (SELECT email FROM clients WHERE client_id = $2)), false),
                COUNT(*)
         FROM inscriptions_seances
         WHERE seance_id = $1 AND date_annulation IS NULL",
    )
    .bind(seance_id)
    .bind(client_id)
    .fetch_one(&mut *transaction)
    .await?;
    if deja_inscrit {
        return Err(ReservationErreur::DejaReservee);
    }
    if places_prises < i64::from(seance.places_max) {
        return Err(ReservationErreur::SeanceDisponible);
    }

    if let Some(tarif_accepte) = demande.tarif_accepte_centimes {
        let tarif = lire_tarif_unitaire(&mut *transaction, seance.type_sport_id).await?;
        if tarif != Some(tarif_accepte) || tarif_accepte < 0 {
            return Err(ReservationErreur::TarifUnitaireModifie);
        }
    } else if chercher_abonnement_disponible(
        &state.db,
        client_id,
        seance.type_sport_id,
        seance.date,
        Some(&mut transaction),
    )
    .await?
    .is_none()
    {
        return Err(ReservationErreur::TarifUnitaireRequis);
    }

    let resultat = sqlx::query(
        "INSERT INTO liste_attente_seances (seance_id, client_id, tarif_accepte_centimes)
         VALUES ($1, $2, $3)
         ON CONFLICT (seance_id, client_id) DO NOTHING",
    )
    .bind(seance_id)
    .bind(client_id)
    .bind(demande.tarif_accepte_centimes)
    .execute(&mut *transaction)
    .await?;
    if resultat.rows_affected() == 0 {
        return Err(ReservationErreur::DejaEnAttente);
    }

    transaction.commit().await?;
    Ok(StatusCode::CREATED)
}

pub async fn quitter_liste_attente(
    State(state): State<AppState>,
    Path(seance_id): Path<i32>,
    headers: HeaderMap,
) -> Result<StatusCode, ReservationErreur> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret)
        .map_err(|_| ReservationErreur::NonAuthentifie)?;
    let mut transaction = state.db.begin().await?;
    charger_seance_transaction(&mut transaction, seance_id).await?;
    let resultat =
        sqlx::query("DELETE FROM liste_attente_seances WHERE seance_id = $1 AND client_id = $2")
            .bind(seance_id)
            .bind(client_id)
            .execute(&mut *transaction)
            .await?;
    if resultat.rows_affected() == 0 {
        return Err(ReservationErreur::AttenteIntrouvable);
    }
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(FromRow)]
struct Candidat {
    ordre: i64,
    client_id: i32,
    email: String,
    tarif_accepte_centimes: Option<i32>,
    deja_inscrit: bool,
}

#[derive(FromRow)]
struct SeanceMail {
    activite: String,
    date_seance: String,
    heure_debut: String,
    heure_fin: String,
}

enum ResultatAttente {
    Confirmee(Option<i32>),
    CreditIndisponible,
}

pub(super) struct NotificationsAttente {
    seance_id: i32,
    seance: SeanceMail,
    destinataires: Vec<(String, ResultatAttente)>,
}

pub(super) async fn verrouiller_credits_promotion(
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
    ligne_a_restituer: Option<i32>,
) -> Result<(), sqlx::Error> {
    // Deux annulations peuvent restituer et débiter les mêmes abonnements, sur des séances différentes.
    sqlx::query(
        "SELECT ac.ligne_abonnement_id
         FROM abonnement_clients AS ac
         JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
         JOIN seances AS s ON s.seance_id = $1
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         WHERE EXISTS (SELECT 1 FROM liste_attente_seances WHERE seance_id = $1)
           AND (ac.ligne_abonnement_id = $2 OR
                (a.type_sport_id = cr.type_sport_id AND EXISTS (
                    SELECT 1 FROM liste_attente_seances AS la
                    WHERE la.seance_id = $1 AND la.client_id = ac.client_id
                )))
         ORDER BY ac.ligne_abonnement_id
         FOR UPDATE OF ac",
    )
    .bind(seance_id)
    .bind(ligne_a_restituer)
    .execute(&mut **transaction)
    .await?;
    Ok(())
}

pub(super) async fn promouvoir_clients(
    db: &PgPool,
    transaction: &mut Transaction<'_, Postgres>,
    seance_id: i32,
) -> Result<Option<NotificationsAttente>, ReservationErreur> {
    let candidats = sqlx::query_as::<_, Candidat>(
        "SELECT la.ordre, la.client_id, la.tarif_accepte_centimes, c.email, EXISTS (
                    SELECT 1 FROM inscriptions_seances AS i
                    WHERE i.seance_id = la.seance_id AND i.date_annulation IS NULL
                      AND (i.client_id = la.client_id OR i.email_invite = c.email)
                ) AS deja_inscrit
         FROM liste_attente_seances AS la
         JOIN clients AS c ON c.client_id = la.client_id
         WHERE la.seance_id = $1
         ORDER BY la.ordre",
    )
    .bind(seance_id)
    .fetch_all(&mut **transaction)
    .await?;
    if candidats.is_empty() {
        return Ok(None);
    }

    let seance = charger_seance_transaction(transaction, seance_id).await?;
    if verifier_reservabilite(&seance).is_err()
        || !reservation_en_ligne_autorisee(transaction, seance.type_sport_id).await?
    {
        return Ok(None);
    }
    let places_prises: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM inscriptions_seances WHERE seance_id = $1 AND date_annulation IS NULL",
    )
    .bind(seance_id)
    .fetch_one(&mut **transaction)
    .await?;
    let mut places_libres = i64::from(seance.places_max) - places_prises;
    let mut destinataires = Vec::new();

    for candidat in candidats {
        if places_libres <= 0 {
            break;
        }
        sqlx::query("DELETE FROM liste_attente_seances WHERE ordre = $1")
            .bind(candidat.ordre)
            .execute(&mut **transaction)
            .await?;
        if candidat.deja_inscrit {
            continue;
        }

        let abonnement = chercher_abonnement_disponible(
            db,
            candidat.client_id,
            seance.type_sport_id,
            seance.date,
            Some(transaction),
        )
        .await?;
        let (ligne_abonnement_id, tarif) = if let Some(abonnement) = abonnement {
            debiter_credit(transaction, abonnement.ligne_abonnement_id).await?;
            (Some(abonnement.ligne_abonnement_id), None)
        } else if let Some(tarif) = candidat.tarif_accepte_centimes {
            (None, Some(tarif))
        } else {
            destinataires.push((candidat.email, ResultatAttente::CreditIndisponible));
            continue;
        };
        inserer_inscription_client(
            transaction,
            seance_id,
            candidat.client_id,
            ligne_abonnement_id,
            tarif,
        )
        .await?;
        places_libres -= 1;
        destinataires.push((candidat.email, ResultatAttente::Confirmee(tarif)));
    }

    if destinataires.is_empty() {
        return Ok(None);
    }
    let seance = sqlx::query_as(
        "SELECT ts.nom AS activite, to_char(s.date, 'DD/MM/YYYY') AS date_seance,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin
         FROM seances AS s
         JOIN type_sports AS ts ON ts.type_sport_id = $2
         WHERE s.seance_id = $1",
    )
    .bind(seance_id)
    .bind(seance.type_sport_id)
    .fetch_one(&mut **transaction)
    .await?;
    Ok(Some(NotificationsAttente {
        seance_id,
        seance,
        destinataires,
    }))
}

pub(super) fn envoyer_notifications(
    notifications: &ServiceNotifications,
    lot: Option<NotificationsAttente>,
) {
    let Some(lot) = lot else { return };
    let notifications = notifications.clone();
    tokio::spawn(async move {
        let horaire = format!("{}–{}", lot.seance.heure_debut, lot.seance.heure_fin);
        for (email, resultat) in lot.destinataires {
            let envoi = match resultat {
                ResultatAttente::Confirmee(tarif) => {
                    notifications
                        .confirmer_reservation_liste_attente(
                            &email,
                            &lot.seance.activite,
                            &lot.seance.date_seance,
                            &horaire,
                            tarif,
                        )
                        .await
                }
                ResultatAttente::CreditIndisponible => {
                    notifications
                        .notifier_credit_indisponible_liste_attente(
                            &email,
                            &lot.seance.activite,
                            &lot.seance.date_seance,
                            &horaire,
                        )
                        .await
                }
            };
            if let Err(erreur) = envoi {
                eprintln!(
                    "Notification de liste d’attente de la séance {} impossible : {erreur}",
                    lot.seance_id
                );
            }
        }
    });
}
