use std::{env, time::Duration};

use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, header::ContentType},
};

#[derive(Clone)]
pub struct ServiceNotifications {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    gestionnaire: Mailbox,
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
