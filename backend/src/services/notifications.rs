use std::{env, time::Duration};

use lettre::{
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, header::ContentType},
};

#[derive(Clone)]
pub struct ServiceNotifications {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    gestionnaire: Mailbox,
    url_frontend: String,
}

impl ServiceNotifications {
    pub fn depuis_configuration() -> Self {
        let gestionnaire = env::var("NOTIFICATION_GESTIONNAIRE_EMAIL")
            .unwrap_or_else(|_| "gestionnaire@kineline.test".to_owned())
            .parse()
            .expect("NOTIFICATION_GESTIONNAIRE_EMAIL doit être une adresse e-mail valide");

        Self {
            transport: AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous("127.0.0.1")
                .port(1025)
                .build(),
            gestionnaire,
            url_frontend: env::var("FRONTEND_BASE_URL")
                .unwrap_or_else(|_| "http://localhost:4200".to_owned()),
        }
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
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let url = self.url_frontend.trim_end_matches('/');
        let corps = format!(
            "Bonjour {nom},\n\nVotre réservation pour {activite} le {date} à {heure} est confirmée.\n\nPour consulter ou annuler votre réservation :\n{url}/annulation-reservation#{jeton}\n\nKineline"
        );
        self.envoyer(&email.into(), "Confirmation de votre réservation", corps)
            .await
    }

    async fn envoyer(
        &self,
        destinataire: &Mailbox,
        sujet: &str,
        corps: String,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let message = Message::builder()
            .from("Kineline <notifications@kineline.test>".parse()?)
            .to(destinataire.clone())
            .subject(sujet)
            .header(ContentType::TEXT_PLAIN)
            .body(corps)?;

        tokio::time::timeout(Duration::from_secs(5), self.transport.send(message)).await??;
        Ok(())
    }
}
