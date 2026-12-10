use std::collections::{BTreeMap, HashSet};

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{delete, get, put},
};
use chrono::NaiveDate;
use sqlx::{PgPool, Postgres, Transaction};

use crate::{
    auth::authenticated_client_id,
    models::{
        gestionnaire::{
            AbonnementGestionnaire, AbonnementProlongeGestionnaire, ClientGestionnaire,
            ClientRetireGestionnaire, InscriptionClientGestionnaire, InscriptionCreeeGestionnaire,
            InscriptionGestionnaire, InscriptionRetireeGestionnaire, PeriodeFermetureGestionnaire,
            PeriodeFermetureRequete, ProlongerAbonnementRequete, RequeteStatistiquesGestionnaire,
            ResultatFermetureGestionnaire, SeanceAnnuleeGestionnaire, SeanceGestionnaire,
            StatistiquesActiviteBrutes, StatistiquesActiviteGestionnaire, StatistiquesGestionnaire,
            SuppressionClientGestionnaire,
        },
        user::Role,
    },
    services::{liste_attente, notifications::ServiceNotifications},
    state::AppState,
};

pub(crate) async fn verifier_acces_gestionnaire(
    entetes: &HeaderMap,
    base_donnees: &PgPool,
    jwt_secret: &str,
) -> Result<(), StatusCode> {
    let client_id =
        authenticated_client_id(entetes, jwt_secret).map_err(|_| StatusCode::UNAUTHORIZED)?;

    let est_gestionnaire: bool = sqlx::query_scalar(
        "SELECT EXISTS (
             SELECT 1
             FROM clients
             WHERE client_id = $1 AND role = 'gestionnaire'
         )",
    )
    .bind(client_id)
    .fetch_one(base_donnees)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if est_gestionnaire {
        Ok(())
    } else {
        Err(StatusCode::UNAUTHORIZED)
    }
}

pub fn routes_gestionnaire() -> Router<AppState> {
    Router::new()
        .route("/seances", get(lister_seances_gestionnaire))
        .route(
            "/seances/annulees",
            get(lister_seances_annulees_gestionnaire),
        )
        .route(
            "/seances/{seance_id}/reactiver",
            put(reactiver_seance_gestionnaire),
        )
        .route("/abonnements", get(lister_abonnements_gestionnaire))
        .route("/statistiques", get(lister_statistiques_gestionnaire))
        .route(
            "/abonnements/{source}/{abonnement_id}/prolonger",
            put(prolonger_abonnement_gestionnaire),
        )
        .route("/clients", get(lister_clients_gestionnaire))
        .route("/clients/{client_id}", delete(supprimer_client_gestionnaire))
        .route(
            "/seances/{seance_id}/inscriptions",
            get(lister_inscriptions_seance).post(ajouter_client_seance),
        )
        .route(
            "/seances/{seance_id}/inscriptions/annulees",
            get(lister_clients_retires_seance),
        )
        .route(
            "/inscriptions/{inscription_id}",
            delete(retirer_client_seance),
        )
        .route(
            "/fermetures",
            get(lister_periodes_fermeture).post(creer_periode_fermeture),
        )
        .route(
            "/fermetures/{periode_id}",
            put(modifier_periode_fermeture).delete(supprimer_periode_fermeture),
        )
}

async fn lister_seances_gestionnaire(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
) -> Result<Json<Vec<SeanceGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let seances = sqlx::query_as::<_, SeanceGestionnaire>(
        "SELECT s.seance_id,
                ts.nom AS activite,
                to_char(s.date, 'DD/MM/YYYY') AS date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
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
         ORDER BY s.heure_debut, s.seance_id",
    )
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(seances))
}

async fn lister_seances_annulees_gestionnaire(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
) -> Result<Json<Vec<SeanceAnnuleeGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let seances = sqlx::query_as::<_, SeanceAnnuleeGestionnaire>(
        "SELECT s.seance_id,
                ts.nom AS activite,
                to_char(s.date, 'DD/MM/YYYY') AS date,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut,
                to_char(s.heure_fin AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_fin,
                s.motif_annulation,
                CASE
                    WHEN s.heure_debut <= statement_timestamp()
                        THEN 'Cette séance est passée.'
                    WHEN EXISTS (
                        SELECT 1
                        FROM periodes_fermeture AS pf
                        WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
                    )
                        THEN 'Une période de fermeture couvre cette date.'
                    ELSE NULL
                END AS motif_blocage_reactivation
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE s.etat = 'cancelled'
         ORDER BY s.date DESC, s.heure_debut DESC, s.seance_id DESC",
    )
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(seances))
}

async fn reactiver_seance_gestionnaire(
    State(etat_application): State<AppState>,
    Path(id_seance): Path<i32>,
    entetes: HeaderMap,
) -> Result<StatusCode, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;
    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query("LOCK TABLE periodes_fermeture IN SHARE MODE")
        .execute(&mut *transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let seance = sqlx::query_as::<_, SeanceReactivableGestionnaire>(
        "SELECT s.etat,
                s.heure_debut > statement_timestamp() AS est_future,
                EXISTS (
                    SELECT 1
                    FROM periodes_fermeture AS pf
                    WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
                ) AS periode_fermeture
         FROM seances AS s
         WHERE s.seance_id = $1
         FOR UPDATE OF s",
    )
    .bind(id_seance)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    if seance.etat != "cancelled"
        || !peut_reactiver_seance(seance.est_future, seance.periode_fermeture)
    {
        return Err(StatusCode::CONFLICT);
    }

    let resultat = sqlx::query(
        "UPDATE seances
         SET etat = 'scheduled', motif_annulation = NULL
         WHERE seance_id = $1
           AND etat = 'cancelled'
           AND heure_debut > statement_timestamp()
           AND NOT EXISTS (
               SELECT 1
               FROM periodes_fermeture AS pf
               WHERE seances.date BETWEEN pf.date_debut AND pf.date_fin
           )",
    )
    .bind(id_seance)
    .execute(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if resultat.rows_affected() != 1 {
        return Err(StatusCode::CONFLICT);
    }

    transaction
        .commit()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}

#[derive(sqlx::FromRow)]
struct SeanceReactivableGestionnaire {
    etat: String,
    est_future: bool,
    periode_fermeture: bool,
}

fn peut_reactiver_seance(est_future: bool, periode_fermeture: bool) -> bool {
    est_future && !periode_fermeture
}

async fn lister_clients_gestionnaire(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
    Query(requete): Query<RequeteStatistiquesGestionnaire>,
) -> Result<Json<Vec<ClientGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let decalage_jours = decalage_jours_periode(requete.periode.as_deref())?;

    let clients = sqlx::query_as::<_, ClientGestionnaire>(
        "WITH clients_ayant_reserve AS (
             SELECT DISTINCT i.client_id
             FROM inscriptions_seances AS i
             JOIN seances AS s ON s.seance_id = i.seance_id
             WHERE i.client_id IS NOT NULL
               AND i.date_annulation IS NULL
               AND s.etat = 'scheduled'
               AND s.date >= CURRENT_DATE - $1::integer
         )
         SELECT c.client_id,
                c.nom,
                c.email,
                c.role,
                (car.client_id IS NOT NULL) AS a_reservation_recente
         FROM clients AS c
         LEFT JOIN clients_ayant_reserve AS car ON car.client_id = c.client_id
         WHERE c.role = 'client'
           AND c.email NOT LIKE 'anonyme-%@supprime.kineline.invalid'
         ORDER BY c.nom, c.email",
    )
    .bind(decalage_jours)
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(clients))
}

async fn supprimer_client_gestionnaire(
    State(etat_application): State<AppState>,
    Path(id_client): Path<i32>,
    entetes: HeaderMap,
) -> Result<Json<SuppressionClientGestionnaire>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    if id_client <= 0 {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let cible = sqlx::query_as::<_, (Role, String)>(
        "SELECT role, email
         FROM clients
         WHERE client_id = $1
         FOR UPDATE",
    )
    .bind(id_client)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    if cible.0 != Role::Client {
        return Err(StatusCode::CONFLICT);
    }
    if est_email_anonymise(&cible.1) {
        return Err(StatusCode::NOT_FOUND);
    }

    // Supprimer les demandes en liste d'attente avant de promouvoir d'autres clients.
    sqlx::query("DELETE FROM liste_attente_seances WHERE client_id = $1")
        .bind(id_client)
        .execute(&mut *transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let seances_futures = sqlx::query_as::<_, (i32, String)>(
        "SELECT DISTINCT s.seance_id, s.etat
         FROM inscriptions_seances AS i
         JOIN seances AS s ON s.seance_id = i.seance_id
         LEFT JOIN inscriptions_seances AS principale
           ON principale.inscription_seance_id = i.inscription_principale_id
         WHERE i.date_annulation IS NULL
           AND s.heure_debut > statement_timestamp()
           AND (
               i.client_id = $1
               OR i.client_reservant_id = $1
               OR principale.client_id = $1
               OR principale.client_reservant_id = $1
           )
         ORDER BY s.seance_id",
    )
    .bind(id_client)
    .fetch_all(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let ids_seances: Vec<i32> = seances_futures.iter().map(|(id, _)| *id).collect();
    let mut reservations_annulees = 0usize;
    let mut notifications_attente = Vec::new();

    if !ids_seances.is_empty() {
        sqlx::query(
            "SELECT seance_id
             FROM seances
             WHERE seance_id = ANY($1)
             ORDER BY seance_id
             FOR UPDATE",
        )
        .bind(&ids_seances)
        .fetch_all(&mut *transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

        let annulees = sqlx::query(
            "UPDATE inscriptions_seances AS i
             SET date_annulation = statement_timestamp()
             WHERE i.seance_id = ANY($1)
               AND i.date_annulation IS NULL
               AND (
                   i.client_id = $2
                   OR i.client_reservant_id = $2
                   OR i.inscription_principale_id IN (
                       SELECT p.inscription_seance_id
                       FROM inscriptions_seances AS p
                       WHERE p.seance_id = ANY($1)
                         AND (p.client_id = $2 OR p.client_reservant_id = $2)
                   )
               )",
        )
        .bind(&ids_seances)
        .bind(id_client)
        .execute(&mut *transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        reservations_annulees = annulees.rows_affected() as usize;

        for (id_seance, etat_seance) in seances_futures {
            if etat_seance != "scheduled" {
                continue;
            }
            liste_attente::verrouiller_credits_promotion(&mut transaction, id_seance, None)
                .await
                .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
            if let Some(lot) = liste_attente::promouvoir_clients(
                &etat_application.db,
                &mut transaction,
                id_seance,
            )
            .await
            .map_err(|erreur| {
                eprintln!(
                    "Échec de la promotion en liste d’attente pour la séance {id_seance} : {erreur:?}"
                );
                StatusCode::INTERNAL_SERVER_ERROR
            })? {
                notifications_attente.push(lot);
            }
        }
    }

    sqlx::query(
        "UPDATE abonnement_clients
         SET statut = 'ANNULE'
         WHERE client_id = $1
           AND statut IN ('ACTIF', 'SUSPENDU', 'EN_ATTENTE')",
    )
    .bind(id_client)
    .execute(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query(
        "UPDATE abonnements_legacy
         SET seances_restantes = 0,
             etat = 'epuise'
         WHERE client_id = $1
           AND (seances_restantes > 0 OR etat IN ('actif', 'en_attente'))",
    )
    .bind(id_client)
    .execute(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query(
        "UPDATE clients
         SET nom = 'Compte supprimé',
             prenom = NULL,
             date_naissance = NULL,
             email = 'anonyme-' || client_id || '@supprime.kineline.invalid',
             password_hash = NULL
         WHERE client_id = $1",
    )
    .bind(id_client)
    .execute(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    transaction
        .commit()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    for lot in notifications_attente {
        liste_attente::envoyer_notifications(&etat_application.notifications, Some(lot));
    }

    Ok(Json(SuppressionClientGestionnaire {
        client_id: id_client,
        reservations_annulees,
    }))
}

async fn lister_statistiques_gestionnaire(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
    Query(requete): Query<RequeteStatistiquesGestionnaire>,
) -> Result<Json<StatistiquesGestionnaire>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let decalage_jours = decalage_jours_periode(requete.periode.as_deref())?;

    let (periode_debut, periode_fin): (NaiveDate, NaiveDate) =
        sqlx::query_as("SELECT CURRENT_DATE - $1::integer, CURRENT_DATE")
            .bind(decalage_jours)
            .fetch_one(&etat_application.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let activites_brutes = sqlx::query_as::<_, StatistiquesActiviteBrutes>(
        "WITH seances_periode AS (
             SELECT s.seance_id, s.etat, s.places_max, cr.type_sport_id
             FROM seances AS s
             JOIN creneaux_recurrents AS cr
               ON cr.creneau_recurrent_id = s.creneau_recurrent_id
             WHERE s.date BETWEEN $1 AND $2
         ),
         inscriptions_par_seance AS (
             SELECT i.seance_id,
                    COUNT(*) FILTER (WHERE i.date_annulation IS NULL)::bigint AS reservations
             FROM inscriptions_seances AS i
             JOIN seances_periode AS s ON s.seance_id = i.seance_id
             GROUP BY i.seance_id
         )
         SELECT ts.nom AS activite,
                COUNT(*) FILTER (WHERE s.etat = 'scheduled')::bigint AS seances_planifiees,
                COUNT(*) FILTER (WHERE s.etat = 'cancelled')::bigint AS seances_annulees,
                COALESCE(
                    SUM(CASE WHEN s.etat = 'scheduled'
                             THEN COALESCE(i.reservations, 0) ELSE 0 END),
                    0
                )::bigint AS reservations,
                COALESCE(
                    SUM(CASE WHEN s.etat = 'scheduled' THEN s.places_max ELSE 0 END),
                    0
                )::bigint AS places_totales
         FROM seances_periode AS s
         JOIN type_sports AS ts ON ts.type_sport_id = s.type_sport_id
         LEFT JOIN inscriptions_par_seance AS i ON i.seance_id = s.seance_id
         GROUP BY ts.type_sport_id, ts.nom
         ORDER BY ts.nom",
    )
    .bind(periode_debut)
    .bind(periode_fin)
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let comptes = sqlx::query_as::<_, (i64, i64)>(
        "WITH clients_ayant_reserve AS (
             SELECT DISTINCT i.client_id
             FROM inscriptions_seances AS i
             JOIN seances AS s ON s.seance_id = i.seance_id
             WHERE i.client_id IS NOT NULL
               AND i.date_annulation IS NULL
               AND s.etat = 'scheduled'
               AND s.date >= $1
         )
         SELECT COUNT(*)::bigint,
                COUNT(*) FILTER (WHERE car.client_id IS NOT NULL)::bigint
         FROM clients AS c
         LEFT JOIN clients_ayant_reserve AS car ON car.client_id = c.client_id
         WHERE c.role = 'client'
           AND c.email NOT LIKE 'anonyme-%@supprime.kineline.invalid'",
    )
    .bind(periode_debut)
    .fetch_one(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let activites: Vec<StatistiquesActiviteGestionnaire> = activites_brutes
        .into_iter()
        .map(|activite| StatistiquesActiviteGestionnaire {
            taux_remplissage: pourcentage(activite.reservations, activite.places_totales),
            activite: activite.activite,
            seances_planifiees: activite.seances_planifiees,
            seances_annulees: activite.seances_annulees,
            reservations: activite.reservations,
            places_totales: activite.places_totales,
        })
        .collect();

    let seances_annulees = activites
        .iter()
        .map(|activite| activite.seances_annulees)
        .sum();
    let seances_totales = activites
        .iter()
        .map(|activite| activite.seances_planifiees + activite.seances_annulees)
        .sum();
    let reservations = activites.iter().map(|activite| activite.reservations).sum();
    let places_totales = activites
        .iter()
        .map(|activite| activite.places_totales)
        .sum();
    let clients_total = comptes.0;
    let clients_actifs = comptes.1;
    let clients_inactifs = clients_total - clients_actifs;

    Ok(Json(StatistiquesGestionnaire {
        periode_debut,
        periode_fin,
        seances_totales,
        seances_annulees,
        taux_annulation: pourcentage(seances_annulees, seances_totales),
        reservations,
        places_totales,
        taux_remplissage: pourcentage(reservations, places_totales),
        clients_total,
        clients_actifs,
        clients_inactifs,
        taux_inactivite: pourcentage(clients_inactifs, clients_total),
        activites,
    }))
}

fn est_email_anonymise(email: &str) -> bool {
    email.starts_with("anonyme-") && email.ends_with("@supprime.kineline.invalid")
}

fn decalage_jours_periode(periode: Option<&str>) -> Result<i32, StatusCode> {
    match periode {
        None | Some("90_jours") => Ok(89),
        Some("aujourd_hui") => Ok(0),
        Some("semaine") => Ok(6),
        Some("mois") => Ok(29),
        Some("an") => Ok(364),
        Some(_) => Err(StatusCode::BAD_REQUEST),
    }
}

fn pourcentage(partie: i64, total: i64) -> f64 {
    if total == 0 {
        0.0
    } else {
        partie as f64 / total as f64 * 100.0
    }
}

async fn lister_abonnements_gestionnaire(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
) -> Result<Json<Vec<AbonnementGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let abonnements = sqlx::query_as::<_, AbonnementGestionnaire>(
        "SELECT source,
                abonnement_id,
                client_id,
                nom,
                email,
                activite,
                seances_total,
                seances_restantes,
                date_debut,
                date_fin,
                statut,
                jours_restants
         FROM (
             SELECT 'catalogue'::text AS source,
                    ac.ligne_abonnement_id::bigint AS abonnement_id,
                    c.client_id,
                    c.nom,
                    c.email,
                    ts.nom AS activite,
                    a.nombre_seance AS seances_total,
                    ac.nb_seance_restante AS seances_restantes,
                    ac.date_debut,
                    ac.date_fin,
                    CASE
                        WHEN ac.statut = 'ANNULE' THEN 'annule'
                        WHEN ac.statut = 'SUSPENDU' THEN 'suspendu'
                        WHEN ac.statut = 'EN_ATTENTE' THEN 'en_attente'
                        WHEN ac.date_fin < CURRENT_DATE THEN 'expire'
                        WHEN ac.nb_seance_restante = 0 OR ac.statut = 'TERMINE' THEN 'epuise'
                        WHEN ac.date_debut > CURRENT_DATE THEN 'a_venir'
                        ELSE 'actif'
                    END AS statut,
                    (ac.date_fin - CURRENT_DATE)::integer AS jours_restants
             FROM abonnement_clients AS ac
             JOIN clients AS c ON c.client_id = ac.client_id
             JOIN abonnements AS a ON a.abonnement_id = ac.abo_id
             JOIN type_sports AS ts ON ts.type_sport_id = a.type_sport_id

             UNION ALL

             SELECT 'legacy'::text AS source,
                    al.abonnement_id::bigint AS abonnement_id,
                    c.client_id,
                    c.nom,
                    c.email,
                    ts.nom AS activite,
                    al.seances_total,
                    al.seances_restantes,
                    al.date_debut,
                    al.date_fin,
                    CASE
                        WHEN al.etat = 'en_attente' THEN 'en_attente'
                        WHEN al.date_fin < CURRENT_DATE OR al.etat = 'expire' THEN 'expire'
                        WHEN al.seances_restantes = 0 OR al.etat = 'epuise' THEN 'epuise'
                        WHEN al.date_debut > CURRENT_DATE THEN 'a_venir'
                        ELSE 'actif'
                    END AS statut,
                    (al.date_fin - CURRENT_DATE)::integer AS jours_restants
             FROM abonnements_legacy AS al
             JOIN clients AS c ON c.client_id = al.client_id
             JOIN type_sports AS ts ON ts.type_sport_id = al.type_sport_id
         ) AS abonnements
         ORDER BY date_fin ASC, nom ASC, source ASC, abonnement_id DESC",
    )
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(abonnements))
}

async fn prolonger_abonnement_gestionnaire(
    State(etat_application): State<AppState>,
    Path((source, id_abonnement)): Path<(String, i64)>,
    entetes: HeaderMap,
    Json(requete): Json<ProlongerAbonnementRequete>,
) -> Result<Json<AbonnementProlongeGestionnaire>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    if id_abonnement <= 0
        || requete.quantite <= 0
        || requete.quantite > requete.unite.limite_quantite()
    {
        return Err(StatusCode::BAD_REQUEST);
    }

    let unite = requete.unite.valeur_sql();
    let resultat = match source.as_str() {
        "catalogue" => sqlx::query_as::<_, AbonnementProlongeGestionnaire>(
            "UPDATE abonnement_clients
                 SET date_fin = CASE $3
                         WHEN 'jours' THEN GREATEST(date_fin, CURRENT_DATE) + $2
                         WHEN 'mois' THEN (
                             GREATEST(date_fin, CURRENT_DATE) + make_interval(months => $2)
                         )::date
                         WHEN 'annees' THEN (
                             GREATEST(date_fin, CURRENT_DATE) + make_interval(years => $2)
                         )::date
                     END,
                     statut = 'ACTIF'
                 WHERE ligne_abonnement_id = $1
                   AND nb_seance_restante > 0
                   AND statut = 'ACTIF'
                 RETURNING date_fin,
                           CASE WHEN date_debut > CURRENT_DATE
                                THEN 'a_venir' ELSE 'actif' END AS statut,
                           (date_fin - CURRENT_DATE)::integer AS jours_restants",
        )
        .bind(id_abonnement)
        .bind(requete.quantite)
        .bind(unite)
        .fetch_optional(&etat_application.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?,
        "legacy" => sqlx::query_as::<_, AbonnementProlongeGestionnaire>(
            "UPDATE abonnements_legacy
                 SET date_fin = CASE $3
                         WHEN 'jours' THEN GREATEST(date_fin, CURRENT_DATE) + $2
                         WHEN 'mois' THEN (
                             GREATEST(date_fin, CURRENT_DATE) + make_interval(months => $2)
                         )::date
                         WHEN 'annees' THEN (
                             GREATEST(date_fin, CURRENT_DATE) + make_interval(years => $2)
                         )::date
                     END,
                     etat = 'actif'
                 WHERE abonnement_id = $1
                   AND seances_restantes > 0
                   AND etat IN ('actif', 'expire')
                 RETURNING date_fin,
                           CASE WHEN date_debut > CURRENT_DATE
                                THEN 'a_venir' ELSE 'actif' END AS statut,
                           (date_fin - CURRENT_DATE)::integer AS jours_restants",
        )
        .bind(id_abonnement)
        .bind(requete.quantite)
        .bind(unite)
        .fetch_optional(&etat_application.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?,
        _ => return Err(StatusCode::NOT_FOUND),
    };

    resultat.map(Json).ok_or(StatusCode::CONFLICT)
}

async fn lister_inscriptions_seance(
    State(etat_application): State<AppState>,
    Path(id_seance): Path<i32>,
    entetes: HeaderMap,
) -> Result<Json<Vec<InscriptionGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let inscriptions = sqlx::query_as::<_, InscriptionGestionnaire>(
        "SELECT i.inscription_seance_id,
                i.client_id,
                COALESCE(c.nom, i.nom_invite, '') AS nom,
                COALESCE(c.email, i.email_invite, '') AS email,
                (i.ligne_abonnement_id IS NOT NULL OR i.abonnement_id IS NOT NULL)
                    AS abonnement_utilise
         FROM inscriptions_seances AS i
         LEFT JOIN clients AS c ON c.client_id = i.client_id
         WHERE i.seance_id = $1 AND i.date_annulation IS NULL
         ORDER BY COALESCE(c.nom, i.nom_invite, ''), COALESCE(c.email, i.email_invite, '')",
    )
    .bind(id_seance)
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(inscriptions))
}

async fn lister_clients_retires_seance(
    State(etat_application): State<AppState>,
    Path(id_seance): Path<i32>,
    entetes: HeaderMap,
) -> Result<Json<Vec<ClientRetireGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let clients = sqlx::query_as::<_, ClientRetireGestionnaire>(
        "WITH retraits AS (
             SELECT i.client_id,
                    c.nom,
                    c.email,
                    i.date_annulation,
                    i.ligne_abonnement_id IS NOT NULL OR i.abonnement_id IS NOT NULL
                        AS abonnement_utilise,
                    ROW_NUMBER() OVER (
                        PARTITION BY i.client_id
                        ORDER BY i.date_annulation DESC, i.inscription_seance_id DESC
                    ) AS rang
             FROM inscriptions_seances AS i
             JOIN clients AS c ON c.client_id = i.client_id
             WHERE i.seance_id = $1
               AND i.date_annulation IS NOT NULL
         )
         SELECT r.client_id,
                r.nom,
                r.email,
                to_char(
                    r.date_annulation AT TIME ZONE 'Europe/Brussels',
                    'DD/MM/YYYY HH24:MI'
                ) AS date_retrait,
                r.abonnement_utilise
         FROM retraits AS r
         WHERE r.rang = 1
           AND NOT EXISTS (
               SELECT 1
               FROM inscriptions_seances AS i_active
               WHERE i_active.seance_id = $1
                 AND i_active.client_id = r.client_id
                 AND i_active.date_annulation IS NULL
           )
         ORDER BY r.date_annulation DESC, r.client_id",
    )
    .bind(id_seance)
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(clients))
}

async fn lister_periodes_fermeture(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
) -> Result<Json<Vec<PeriodeFermetureGestionnaire>>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let periodes = sqlx::query_as::<_, PeriodeFermetureGestionnaire>(
        "SELECT periode_fermeture_id, date_debut, date_fin, motif
         FROM periodes_fermeture
         ORDER BY date_debut DESC, periode_fermeture_id DESC",
    )
    .fetch_all(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(periodes))
}

async fn creer_periode_fermeture(
    State(etat_application): State<AppState>,
    entetes: HeaderMap,
    Json(requete): Json<PeriodeFermetureRequete>,
) -> Result<(StatusCode, Json<ResultatFermetureGestionnaire>), StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;
    let requete = valider_periode_fermeture(requete)?;
    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query(
        "INSERT INTO periodes_fermeture (date_debut, date_fin, motif)
         VALUES ($1, $2, $3)",
    )
    .bind(requete.date_debut)
    .bind(requete.date_fin)
    .bind(&requete.motif)
    .execute(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let resultat =
        appliquer_fermeture(transaction, &etat_application.notifications, requete).await?;

    Ok((StatusCode::CREATED, Json(resultat)))
}

async fn modifier_periode_fermeture(
    State(etat_application): State<AppState>,
    Path(id_periode): Path<i32>,
    entetes: HeaderMap,
    Json(requete): Json<PeriodeFermetureRequete>,
) -> Result<Json<ResultatFermetureGestionnaire>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;
    let requete = valider_periode_fermeture(requete)?;
    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let periode_modifiee = sqlx::query_scalar::<_, i32>(
        "UPDATE periodes_fermeture
         SET date_debut = $1, date_fin = $2, motif = $3
         WHERE periode_fermeture_id = $4
         RETURNING periode_fermeture_id",
    )
    .bind(requete.date_debut)
    .bind(requete.date_fin)
    .bind(&requete.motif)
    .bind(id_periode)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if periode_modifiee.is_none() {
        return Err(StatusCode::NOT_FOUND);
    }

    let resultat =
        appliquer_fermeture(transaction, &etat_application.notifications, requete).await?;

    Ok(Json(resultat))
}

async fn supprimer_periode_fermeture(
    State(etat_application): State<AppState>,
    Path(id_periode): Path<i32>,
    entetes: HeaderMap,
) -> Result<StatusCode, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;

    let resultat = sqlx::query(
        "DELETE FROM periodes_fermeture
         WHERE periode_fermeture_id = $1",
    )
    .bind(id_periode)
    .execute(&etat_application.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if resultat.rows_affected() == 0 {
        return Err(StatusCode::NOT_FOUND);
    }

    Ok(StatusCode::NO_CONTENT)
}

struct PeriodeFermetureValidee {
    date_debut: NaiveDate,
    date_fin: NaiveDate,
    motif: String,
}

fn valider_periode_fermeture(
    requete: PeriodeFermetureRequete,
) -> Result<PeriodeFermetureValidee, StatusCode> {
    let motif = requete.motif.trim().to_owned();
    if requete.date_debut > requete.date_fin || motif.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }

    Ok(PeriodeFermetureValidee {
        date_debut: requete.date_debut,
        date_fin: requete.date_fin,
        motif,
    })
}

#[derive(sqlx::FromRow)]
struct InscriptionAnnuleeFermeture {
    seance_id: i32,
    etait_en_attente: bool,
    ligne_abonnement_id: Option<i32>,
    abonnement_id: Option<i32>,
    email: Option<String>,
    activite: String,
    date_seance: String,
    heure_debut: String,
}

async fn appliquer_fermeture(
    mut transaction: Transaction<'_, Postgres>,
    notifications: &ServiceNotifications,
    requete: PeriodeFermetureValidee,
) -> Result<ResultatFermetureGestionnaire, StatusCode> {
    let (resultat, inscriptions) = annuler_seances_periode(
        &mut transaction,
        requete.date_debut,
        requete.date_fin,
        &requete.motif,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if !inscriptions.is_empty() {
        let notifications = notifications.clone();
        let motif = requete.motif;
        tokio::spawn(async move {
            let mut destinataires = HashSet::new();
            for inscription in inscriptions {
                let Some(email) = inscription.email.as_deref() else {
                    continue;
                };
                if !destinataires.insert((inscription.seance_id, email.trim().to_lowercase())) {
                    continue;
                }
                if let Err(erreur) = notifications
                    .notifier_annulation_seance(
                        email,
                        &inscription.activite,
                        &inscription.date_seance,
                        &inscription.heure_debut,
                        &motif,
                    )
                    .await
                {
                    eprintln!(
                        "Échec de la notification d’annulation de la séance {} : {erreur}",
                        inscription.seance_id
                    );
                }
            }
        });
    }

    Ok(resultat)
}

async fn annuler_seances_periode(
    transaction: &mut Transaction<'_, Postgres>,
    date_debut: NaiveDate,
    date_fin: NaiveDate,
    motif: &str,
) -> Result<
    (
        ResultatFermetureGestionnaire,
        Vec<InscriptionAnnuleeFermeture>,
    ),
    StatusCode,
> {
    let seances = sqlx::query_scalar::<_, i32>(
        "SELECT seance_id
         FROM seances
         WHERE date BETWEEN $1 AND $2
           AND etat = 'scheduled'
           AND heure_debut > statement_timestamp()
         ORDER BY seance_id
         FOR UPDATE",
    )
    .bind(date_debut)
    .bind(date_fin)
    .fetch_all(&mut **transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if seances.is_empty() {
        return Ok((
            ResultatFermetureGestionnaire {
                seances_annulees: 0,
                inscriptions_annulees: 0,
                credits_restitues: 0,
            },
            Vec::new(),
        ));
    }

    sqlx::query(
        "UPDATE seances
         SET etat = 'cancelled', motif_annulation = $2
         WHERE seance_id = ANY($1)",
    )
    .bind(&seances)
    .bind(motif)
    .execute(&mut **transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let inscriptions = sqlx::query_as::<_, InscriptionAnnuleeFermeture>(
        "WITH inscriptions_annulees AS (
             UPDATE inscriptions_seances
             SET date_annulation = statement_timestamp()
             WHERE seance_id = ANY($1) AND date_annulation IS NULL
             RETURNING seance_id, client_id, email_invite, ligne_abonnement_id, abonnement_id,
                       inscription_principale_id
         ), attentes_supprimees AS (
             DELETE FROM liste_attente_seances
             WHERE seance_id = ANY($1)
             RETURNING seance_id, client_id
         ), personnes_concernees AS (
             SELECT *, false AS etait_en_attente FROM inscriptions_annulees
             UNION ALL
             SELECT seance_id, client_id, NULL, NULL, NULL, NULL, true FROM attentes_supprimees
         )
         SELECT i.seance_id, i.etait_en_attente, i.ligne_abonnement_id, i.abonnement_id,
                COALESCE(c.email, i.email_invite, reservant.email, principale.email_invite) AS email,
                ts.nom AS activite,
                to_char(s.date, 'DD/MM/YYYY') AS date_seance,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut
         FROM personnes_concernees AS i
         LEFT JOIN clients AS c ON c.client_id = i.client_id
         LEFT JOIN inscriptions_seances AS principale
           ON principale.inscription_seance_id = i.inscription_principale_id
         LEFT JOIN clients AS reservant ON reservant.client_id = principale.client_reservant_id
         JOIN seances AS s ON s.seance_id = i.seance_id
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id",
    )
    .bind(&seances)
    .fetch_all(&mut **transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut credits_abonnement = BTreeMap::<i32, i32>::new();
    let mut credits_abonnement_legacy = BTreeMap::<i32, i32>::new();
    let mut nombre_credits_restitues = 0;
    for inscription in &inscriptions {
        if let Some(id_ligne_abonnement) = inscription.ligne_abonnement_id {
            *credits_abonnement.entry(id_ligne_abonnement).or_default() += 1;
            nombre_credits_restitues += 1;
        } else if let Some(id_abonnement_legacy) = inscription.abonnement_id {
            *credits_abonnement_legacy
                .entry(id_abonnement_legacy)
                .or_default() += 1;
            nombre_credits_restitues += 1;
        }
    }

    for (id_ligne_abonnement, nombre_credits) in credits_abonnement {
        let resultat = sqlx::query(
            "UPDATE abonnement_clients
             SET nb_seance_restante = nb_seance_restante + $2,
                 statut = CASE WHEN statut = 'TERMINE' THEN 'ACTIF' ELSE statut END
             WHERE ligne_abonnement_id = $1",
        )
        .bind(id_ligne_abonnement)
        .bind(nombre_credits)
        .execute(&mut **transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        if resultat.rows_affected() != 1 {
            return Err(StatusCode::INTERNAL_SERVER_ERROR);
        }
    }

    for (id_abonnement_legacy, nombre_credits) in credits_abonnement_legacy {
        let resultat = sqlx::query(
            "UPDATE abonnements_legacy
             SET seances_restantes = LEAST(seances_total, seances_restantes + $2),
                 etat = CASE WHEN etat = 'epuise' THEN 'actif' ELSE etat END
             WHERE abonnement_id = $1",
        )
        .bind(id_abonnement_legacy)
        .bind(nombre_credits)
        .execute(&mut **transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        if resultat.rows_affected() != 1 {
            return Err(StatusCode::INTERNAL_SERVER_ERROR);
        }
    }

    Ok((
        ResultatFermetureGestionnaire {
            seances_annulees: seances.len(),
            inscriptions_annulees: inscriptions.iter().filter(|i| !i.etait_en_attente).count(),
            credits_restitues: nombre_credits_restitues,
        },
        inscriptions,
    ))
}

#[derive(sqlx::FromRow)]
struct SeanceAInscrire {
    seance_id: i32,
    type_sport_id: i32,
    date: NaiveDate,
    places_max: i32,
    etat: String,
    est_future: bool,
    periode_fermeture: bool,
}

#[derive(sqlx::FromRow)]
struct AbonnementDisponibleGestionnaire {
    ligne_abonnement_id: i32,
}

async fn ajouter_client_seance(
    State(etat_application): State<AppState>,
    Path(id_seance): Path<i32>,
    entetes: HeaderMap,
    Json(requete): Json<InscriptionClientGestionnaire>,
) -> Result<(StatusCode, Json<InscriptionCreeeGestionnaire>), StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;
    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let seance = sqlx::query_as::<_, SeanceAInscrire>(
        "SELECT s.seance_id,
                cr.type_sport_id,
                s.date,
                s.places_max,
                s.etat,
                s.heure_debut > statement_timestamp() AS est_future,
                EXISTS (
                    SELECT 1
                    FROM periodes_fermeture AS pf
                    WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
                ) AS periode_fermeture
         FROM seances AS s
         JOIN creneaux_recurrents AS cr
           ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         WHERE s.seance_id = $1
         FOR UPDATE OF s",
    )
    .bind(id_seance)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    if seance.etat != "scheduled" || !seance.est_future || seance.periode_fermeture {
        return Err(StatusCode::CONFLICT);
    }

    let client_existant: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM clients WHERE client_id = $1)")
            .bind(requete.client_id)
            .fetch_one(&mut *transaction)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if !client_existant {
        return Err(StatusCode::NOT_FOUND);
    }

    let (deja_inscrit, nombre_inscriptions): (bool, i64) = sqlx::query_as(
        "SELECT COALESCE(bool_or(client_id = $2), false), COUNT(*)
         FROM inscriptions_seances
         WHERE seance_id = $1 AND date_annulation IS NULL",
    )
    .bind(seance.seance_id)
    .bind(requete.client_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if deja_inscrit || nombre_inscriptions >= i64::from(seance.places_max) {
        return Err(StatusCode::CONFLICT);
    }

    let abonnement = if requete.utiliser_credit != Some(false) {
        sqlx::query_as::<_, AbonnementDisponibleGestionnaire>(
            "SELECT ac.ligne_abonnement_id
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
        .bind(requete.client_id)
        .bind(seance.type_sport_id)
        .bind(seance.date)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    } else {
        None
    };
    if requete.utiliser_credit == Some(true) && abonnement.is_none() {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }

    let id_ligne_abonnement = abonnement
        .as_ref()
        .map(|abonnement| abonnement.ligne_abonnement_id);
    let seances_restantes = if let Some(abonnement) = abonnement.as_ref() {
        Some(
            sqlx::query_scalar::<_, i32>(
                "UPDATE abonnement_clients
                 SET nb_seance_restante = nb_seance_restante - 1,
                     statut = CASE WHEN nb_seance_restante = 1 THEN 'TERMINE' ELSE statut END
                 WHERE ligne_abonnement_id = $1 AND nb_seance_restante > 0
                 RETURNING nb_seance_restante",
            )
            .bind(abonnement.ligne_abonnement_id)
            .fetch_one(&mut *transaction)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?,
        )
    } else {
        None
    };

    let inscription_seance_id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO inscriptions_seances (
             seance_id,
             client_id,
             ligne_abonnement_id,
             status_paiement,
             client_reservant_id
         )
         VALUES ($1, $2, $3, 'non_requis', $2)
         RETURNING inscription_seance_id",
    )
    .bind(seance.seance_id)
    .bind(requete.client_id)
    .bind(id_ligne_abonnement)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|erreur| {
        if matches!(&erreur, sqlx::Error::Database(database) if database.is_unique_violation()) {
            StatusCode::CONFLICT
        } else {
            StatusCode::INTERNAL_SERVER_ERROR
        }
    })?;

    transaction
        .commit()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok((
        StatusCode::CREATED,
        Json(InscriptionCreeeGestionnaire {
            inscription_seance_id,
            seances_restantes,
        }),
    ))
}

#[derive(sqlx::FromRow)]
struct InscriptionARetirer {
    ligne_abonnement_id: Option<i32>,
    abonnement_id: Option<i32>,
    email: Option<String>,
    activite: String,
    date_seance: String,
    heure_debut: String,
}

async fn retirer_client_seance(
    State(etat_application): State<AppState>,
    Path(id_inscription): Path<i64>,
    entetes: HeaderMap,
) -> Result<Json<InscriptionRetireeGestionnaire>, StatusCode> {
    verifier_acces_gestionnaire(&entetes, &etat_application.db, &etat_application.jwt_secret)
        .await?;
    let mut transaction = etat_application
        .db
        .begin()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let id_seance = sqlx::query_scalar::<_, i32>(
        "SELECT seance_id
         FROM inscriptions_seances
         WHERE inscription_seance_id = $1 AND date_annulation IS NULL",
    )
    .bind(id_inscription)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    let seance_future: Option<bool> = sqlx::query_scalar(
        "SELECT heure_debut > statement_timestamp()
         FROM seances
         WHERE seance_id = $1 AND etat = 'scheduled'
         FOR UPDATE",
    )
    .bind(id_seance)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if seance_future != Some(true) {
        return Err(StatusCode::CONFLICT);
    }

    let inscription = sqlx::query_as::<_, InscriptionARetirer>(
        "SELECT i.ligne_abonnement_id, i.abonnement_id,
                COALESCE(c.email, i.email_invite) AS email,
                ts.nom AS activite,
                to_char(s.date, 'DD/MM/YYYY') AS date_seance,
                to_char(s.heure_debut AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS heure_debut
         FROM inscriptions_seances AS i
         LEFT JOIN clients AS c ON c.client_id = i.client_id
         JOIN seances AS s ON s.seance_id = i.seance_id
         JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
         JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
         WHERE i.inscription_seance_id = $1 AND i.date_annulation IS NULL
         FOR UPDATE OF i",
    )
    .bind(id_inscription)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    sqlx::query(
        "UPDATE inscriptions_seances
         SET date_annulation = statement_timestamp()
         WHERE inscription_seance_id = $1",
    )
    .bind(id_inscription)
    .execute(&mut *transaction)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    liste_attente::verrouiller_credits_promotion(
        &mut transaction,
        id_seance,
        inscription.ligne_abonnement_id,
    )
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let seances_restantes = if let Some(id_ligne_abonnement) = inscription.ligne_abonnement_id {
        Some(
            sqlx::query_scalar::<_, i32>(
                "UPDATE abonnement_clients
                 SET nb_seance_restante = nb_seance_restante + 1,
                     statut = CASE WHEN statut = 'TERMINE' THEN 'ACTIF' ELSE statut END
                 WHERE ligne_abonnement_id = $1
                 RETURNING nb_seance_restante",
            )
            .bind(id_ligne_abonnement)
            .fetch_one(&mut *transaction)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?,
        )
    } else if let Some(id_abonnement_legacy) = inscription.abonnement_id {
        Some(
            sqlx::query_scalar::<_, i32>(
                "UPDATE abonnements_legacy
                 SET seances_restantes = LEAST(seances_total, seances_restantes + 1),
                     etat = CASE WHEN etat = 'epuise' THEN 'actif' ELSE etat END
                 WHERE abonnement_id = $1
                 RETURNING seances_restantes",
            )
            .bind(id_abonnement_legacy)
            .fetch_one(&mut *transaction)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?,
        )
    } else {
        None
    };

    let notifications_attente = liste_attente::promouvoir_clients(
        &etat_application.db,
        &mut transaction,
        id_seance,
    )
    .await
    .map_err(|erreur| {
        eprintln!(
            "Échec de la promotion en liste d’attente pour la séance {id_seance} : {erreur:?}"
        );
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    transaction
        .commit()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    liste_attente::envoyer_notifications(&etat_application.notifications, notifications_attente);
    if let Some(email) = inscription.email {
        let notifications = etat_application.notifications;
        tokio::spawn(async move {
            if let Err(erreur) = notifications
                .notifier_retrait_seance(
                    &email,
                    &inscription.activite,
                    &inscription.date_seance,
                    &inscription.heure_debut,
                )
                .await
            {
                eprintln!(
                    "Notification de retrait de l’inscription {id_inscription} impossible : {erreur}"
                );
            }
        });
    }

    Ok(Json(InscriptionRetireeGestionnaire { seances_restantes }))
}

pub async fn profil(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<crate::models::user::User>, StatusCode> {
    let client_id =
        authenticated_client_id(&headers, &state.jwt_secret).map_err(|_| StatusCode::UNAUTHORIZED)?;

    sqlx::query_as::<_, crate::models::user::User>(
        "SELECT client_id, concat_ws(' ', NULLIF(prenom, ''), nom) AS name,
                prenom, nom, date_naissance, email, role
         FROM clients
         WHERE client_id = $1 AND role = 'gestionnaire'",
    )
    .bind(client_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .map(Json)
    .ok_or(StatusCode::UNAUTHORIZED)
}

pub async fn deconnexion() -> StatusCode {
    StatusCode::NO_CONTENT
}

#[cfg(test)]
mod tests {
    use super::{
        decalage_jours_periode, est_email_anonymise, peut_reactiver_seance, pourcentage,
        valider_periode_fermeture,
    };
    use crate::models::gestionnaire::PeriodeFermetureRequete;
    use axum::http::StatusCode;
    use chrono::NaiveDate;

    #[test]
    fn calcule_les_pourcentages_sans_division_par_zero() {
        assert_eq!(pourcentage(1, 4), 25.0);
        assert_eq!(pourcentage(0, 0), 0.0);
    }

    #[test]
    fn valide_les_dates_et_le_motif_d_une_fermeture() {
        let periode = valider_periode_fermeture(PeriodeFermetureRequete {
            date_debut: NaiveDate::from_ymd_opt(2026, 8, 1).unwrap(),
            date_fin: NaiveDate::from_ymd_opt(2026, 8, 14).unwrap(),
            motif: "  Congés d’été  ".to_owned(),
        })
        .unwrap();
        assert_eq!(periode.motif, "Congés d’été");

        assert!(matches!(
            valider_periode_fermeture(PeriodeFermetureRequete {
                date_debut: NaiveDate::from_ymd_opt(2026, 8, 15).unwrap(),
                date_fin: NaiveDate::from_ymd_opt(2026, 8, 14).unwrap(),
                motif: "Fermeture".to_owned(),
            }),
            Err(StatusCode::BAD_REQUEST)
        ));
        assert!(matches!(
            valider_periode_fermeture(PeriodeFermetureRequete {
                date_debut: NaiveDate::from_ymd_opt(2026, 8, 1).unwrap(),
                date_fin: NaiveDate::from_ymd_opt(2026, 8, 14).unwrap(),
                motif: "   ".to_owned(),
            }),
            Err(StatusCode::BAD_REQUEST)
        ));
    }

    #[test]
    fn ne_reactive_que_les_seances_futures_hors_fermeture() {
        assert!(peut_reactiver_seance(true, false));
        assert!(!peut_reactiver_seance(false, false));
        assert!(!peut_reactiver_seance(true, true));
    }

    #[test]
    fn mappe_les_periodes_de_statistiques_valides() {
        assert_eq!(decalage_jours_periode(None), Ok(89));
        assert_eq!(decalage_jours_periode(Some("aujourd_hui")), Ok(0));
        assert_eq!(decalage_jours_periode(Some("semaine")), Ok(6));
        assert_eq!(decalage_jours_periode(Some("mois")), Ok(29));
        assert_eq!(decalage_jours_periode(Some("90_jours")), Ok(89));
        assert_eq!(decalage_jours_periode(Some("an")), Ok(364));
        assert_eq!(
            decalage_jours_periode(Some("inconnue")),
            Err(StatusCode::BAD_REQUEST)
        );
    }

    #[test]
    fn reconnait_un_email_anonymise() {
        assert!(est_email_anonymise("anonyme-42@supprime.kineline.invalid"));
        assert!(!est_email_anonymise("alice@kineline.test"));
    }
}
