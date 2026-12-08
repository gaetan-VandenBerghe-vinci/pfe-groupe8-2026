use std::{env, time::Duration};

use lettre::{
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, header::ContentType},
    transport::smtp::authentication::Credentials,
};

#[derive(Clone)]
pub struct ServiceNotifications {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    expediteur: Mailbox,
    gestionnaire: Mailbox,
    contact: Address,
    url_frontend: String,
}

impl ServiceNotifications {
    pub fn depuis_configuration() -> Result<Self, String> {
        let smtp_host = env::var_os("SMTP_HOST");
        let (transport, expediteur, gestionnaire) = if smtp_host.is_some() {
            let hote = variable_obligatoire("SMTP_HOST")?;
            let port = env::var("SMTP_PORT")
                .unwrap_or_else(|_| "587".to_owned())
                .parse::<u16>()
                .ok()
                .filter(|port| *port > 0)
                .ok_or("SMTP_PORT doit être un port valide.")?;
            let identifiant = variable_obligatoire("SMTP_USERNAME")?;
            let cle = variable_obligatoire("SMTP_PASSWORD")?;
            let expediteur = lire_mailbox("SMTP_FROM", &variable_obligatoire("SMTP_FROM")?)?;
            let gestionnaire = lire_mailbox(
                "NOTIFICATION_GESTIONNAIRE_EMAIL",
                &variable_obligatoire("NOTIFICATION_GESTIONNAIRE_EMAIL")?,
            )?;
            let constructeur = if port == 465 {
                AsyncSmtpTransport::<Tokio1Executor>::relay(&hote)
            } else {
                AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&hote)
            }
            .map_err(|_| "Impossible de configurer TLS pour SMTP_HOST.")?;

            println!("Notifications : mode SMTP avec TLS (port {port})");
            (
                constructeur
                    .port(port)
                    .credentials(Credentials::new(identifiant, cle))
                    .build(),
                expediteur,
                gestionnaire,
            )
        } else {
            let gestionnaire = env::var("NOTIFICATION_GESTIONNAIRE_EMAIL")
                .unwrap_or_else(|_| "gestionnaire@kineline.test".to_owned());
            println!("Notifications : Mailpit sur 127.0.0.1:1025");
            (
                AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous("127.0.0.1")
                    .port(1025)
                    .build(),
                lire_mailbox(
                    "Expéditeur de démonstration",
                    "Kineline <notifications@kineline.test>",
                )?,
                lire_mailbox("NOTIFICATION_GESTIONNAIRE_EMAIL", &gestionnaire)?,
            )
        };

        Ok(Self {
            transport,
            expediteur,
            gestionnaire,
            contact: env::var("NOTIFICATION_CONTACT_EMAIL")
                .unwrap_or_else(|_| "info@kineline.be".to_owned())
                .trim()
                .parse()
                .map_err(
                    |_| "NOTIFICATION_CONTACT_EMAIL doit contenir une adresse e-mail valide.",
                )?,
            url_frontend: env::var("FRONTEND_BASE_URL")
                .unwrap_or_else(|_| "http://localhost:4200".to_owned()),
        })
    }

    pub async fn notifier_annulation_reservation(
        &self,
        client: &str,
        activite: &str,
        date: &str,
        heure: &str,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let corps = format!(
            "Bonjour,\n\n{client} a annulé son inscription à la séance de {activite} du {date} à {heure}.\n\nKineline"
        );
        self.envoyer(&self.gestionnaire, "Annulation d’une inscription", corps)
            .await
    }

    pub async fn confirmer_reservation_invite(
        &self,
        email: Address,
        nom: &str,
        activite: &str,
        date: &str,
        heure: &str,
        jeton: &str,
        accompagnant: Option<&str>,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let url = self.url_frontend.trim_end_matches('/');
        let participants = accompagnant
            .map(|accompagnant| format!("\nPlaces réservées pour {nom} et {accompagnant}.\n"))
            .unwrap_or_default();
        let corps = format!(
            "Bonjour {nom},\n\nVotre réservation pour {activite} le {date} à {heure} est confirmée.\n{participants}\nPour consulter ou annuler votre réservation :\n{url}/annulation-reservation#{jeton}\n\nKineline"
        );
        self.envoyer(&email.into(), "Confirmation de votre réservation", corps)
            .await
    }

    pub async fn notifier_annulation_seance(
        &self,
        email: &str,
        activite: &str,
        date: &str,
        heure: &str,
        motif: &str,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let adresse: Address = email.trim().parse()?;
        let corps = format!(
            "Bonjour,\n\nVotre séance de {activite} prévue le {date} à {heure} est annulée.\n\nMotif de l’annulation\n{motif}\n\nKineline"
        );
        self.envoyer(&adresse.into(), "Annulation de votre séance", corps)
            .await
    }

    pub async fn notifier_retrait_seance(
        &self,
        email: &str,
        activite: &str,
        date: &str,
        heure: &str,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let adresse: Address = email.trim().parse()?;
        let corps = format!(
            "Bonjour,\n\nVous avez été retiré de la séance de {activite} du {date} à {heure}.\n\nSi c’est une erreur, veuillez nous contacter à l’adresse {}.\n\nKineline",
            self.contact
        );
        self.envoyer(&adresse.into(), "Retrait de votre réservation", corps)
            .await
    }

    pub async fn confirmer_reservation_liste_attente(
        &self,
        email: &str,
        activite: &str,
        date: &str,
        horaire: &str,
        tarif_centimes: Option<i32>,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let adresse: Address = email.trim().parse()?;
        let paiement = match tarif_centimes {
            Some(centimes) => format!(
                "Le montant de {},{:02} € est à régler sur place.",
                centimes / 100,
                centimes % 100
            ),
            None => "Un crédit de votre abonnement a été utilisé.".to_owned(),
        };
        let url = self.url_frontend.trim_end_matches('/');
        let corps = format!(
            "Bonjour,\n\nUne place s’est libérée. Votre réservation pour {activite} le {date} à {horaire} est confirmée.\n\n{paiement}\n\nMes réservations : {url}/reservations\n\nKineline"
        );
        self.envoyer(&adresse.into(), "Votre place est confirmée", corps)
            .await
    }

    pub async fn notifier_credit_indisponible_liste_attente(
        &self,
        email: &str,
        activite: &str,
        date: &str,
        horaire: &str,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let adresse: Address = email.trim().parse()?;
        let corps = format!(
            "Bonjour,\n\nUne place s’est libérée pour {activite} le {date} à {horaire}. Aucun crédit utilisable ni accord pour le tarif à l’unité n’était disponible à ce moment. Votre demande a donc été retirée de la liste d’attente et la place a été libérée pour la personne suivante.\n\nKineline"
        );
        self.envoyer(&adresse.into(), "Votre demande en liste d’attente", corps)
            .await
    }

    async fn envoyer(
        &self,
        destinataire: &Mailbox,
        sujet: &str,
        corps: String,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let message = Message::builder()
            .from(self.expediteur.clone())
            .to(destinataire.clone())
            .subject(sujet)
            .header(ContentType::TEXT_PLAIN)
            .body(corps)?;

        tokio::time::timeout(Duration::from_secs(15), self.transport.send(message)).await??;
        Ok(())
    }
}

fn variable_obligatoire(nom: &str) -> Result<String, String> {
    env::var(nom)
        .ok()
        .filter(|valeur| !valeur.trim().is_empty())
        .ok_or_else(|| format!("{nom} doit être défini en mode SMTP."))
}

fn lire_mailbox(nom: &str, valeur: &str) -> Result<Mailbox, String> {
    valeur
        .parse()
        .map_err(|_| format!("{nom} doit contenir une adresse e-mail valide."))
}
