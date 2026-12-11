use std::{env, time::Duration};

use lettre::{
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, MultiPart},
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

#[derive(Clone, Copy)]
enum TonBadge {
    Confirmation,
    Avertissement,
    Alerte,
}

impl TonBadge {
    fn styles_badge(self) -> &'static str {
        match self {
            Self::Confirmation => "background:#e6f7f2;color:#0f766e;border:1px solid #99f6e4;",
            Self::Avertissement => "background:#fef3c7;color:#b45309;border:1px solid #fde68a;",
            Self::Alerte => "background:#fee2e2;color:#b91c1c;border:1px solid #fecaca;",
        }
    }

    fn styles_encart(self) -> &'static str {
        match self {
            Self::Confirmation => {
                "background:#f0fdfa;border-left:4px solid #0f766e;color:#134e4a;"
            }
            Self::Avertissement => {
                "background:#fffbeb;border-left:4px solid #d97706;color:#78350f;"
            }
            Self::Alerte => "background:#fef2f2;border-left:4px solid #dc2626;color:#7f1d1d;",
        }
    }
}

struct GabaritEmail<'a> {
    badge: &'a str,
    ton: TonBadge,
    titre: &'a str,
    intro_html: String,
    details: Vec<(&'static str, String)>,
    encart: Option<(TonBadge, &'a str, String)>,
    cta: Option<(&'a str, String)>,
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
            let mailpit_host = env::var("MAILPIT_HOST")
                .ok()
                .filter(|valeur| !valeur.trim().is_empty())
                .unwrap_or_else(|| "127.0.0.1".to_owned());
            let mailpit_port = env::var("MAILPIT_PORT")
                .unwrap_or_else(|_| "1025".to_owned())
                .parse::<u16>()
                .ok()
                .filter(|port| *port > 0)
                .ok_or("MAILPIT_PORT doit être un port valide.")?;
            let gestionnaire = env::var("NOTIFICATION_GESTIONNAIRE_EMAIL")
                .unwrap_or_else(|_| "gestionnaire@kineline.test".to_owned());
            println!("Notifications : Mailpit sur {mailpit_host}:{mailpit_port}");
            (
                AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&mailpit_host)
                    .port(mailpit_port)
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
        let url = self.url_frontend.trim_end_matches('/');
        let texte = format!(
            "Bonjour,\n\n{client} a annulé son inscription à la séance de {activite} du {date} à {heure}.\n\nEspace gestionnaire : {url}/gestionnaire/seances\n\nKineline"
        );
        let html = self.construire_html(GabaritEmail {
            badge: "Notification gestionnaire",
            ton: TonBadge::Avertissement,
            titre: "Annulation d’une inscription",
            intro_html: format!(
                "Bonjour,<br><br><strong>{}</strong> a annulé son inscription à la séance suivante :",
                echapper_html(client)
            ),
            details: vec![
                ("Client", echapper_html(client)),
                ("Activité", echapper_html(activite)),
                ("Date", echapper_html(date)),
                ("Heure", echapper_html(heure)),
            ],
            encart: None,
            cta: Some((
                "Ouvrir l’espace gestionnaire",
                format!("{url}/gestionnaire/seances"),
            )),
        });

        self.envoyer(&self.gestionnaire, "Annulation d’une inscription", texte, html)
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
        let lien_annulation = format!("{url}/annulation-reservation#{jeton}");
        let participants_texte = accompagnant
            .map(|accompagnant| format!("\nPlaces réservées pour {nom} et {accompagnant}.\n"))
            .unwrap_or_default();
        let texte = format!(
            "Bonjour {nom},\n\nVotre réservation pour {activite} le {date} à {heure} est confirmée.\n{participants_texte}\nPour consulter ou annuler votre réservation :\n{lien_annulation}\n\nKineline"
        );

        let mut details = vec![
            ("Activité", echapper_html(activite)),
            ("Date", echapper_html(date)),
            ("Heure", echapper_html(heure)),
        ];
        if let Some(accompagnant) = accompagnant {
            details.push((
                "Participants",
                format!(
                    "{} et {}",
                    echapper_html(nom),
                    echapper_html(accompagnant)
                ),
            ));
        }

        let html = self.construire_html(GabaritEmail {
            badge: "Confirmation",
            ton: TonBadge::Confirmation,
            titre: "Votre réservation est confirmée",
            intro_html: format!(
                "Bonjour <strong>{}</strong>,<br><br>Nous avons bien enregistré votre réservation. Voici le récapitulatif de votre séance :",
                echapper_html(nom)
            ),
            details,
            encart: None,
            cta: Some(("Consulter ou annuler ma réservation", lien_annulation)),
        });

        self.envoyer(&email.into(), "Confirmation de votre réservation", texte, html)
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
        let url = self.url_frontend.trim_end_matches('/');
        let texte = format!(
            "Bonjour,\n\nVotre séance de {activite} prévue le {date} à {heure} est annulée.\n\nMotif de l’annulation\n{motif}\n\nKineline"
        );
        let html = self.construire_html(GabaritEmail {
            badge: "Séance annulée",
            ton: TonBadge::Alerte,
            titre: "Annulation de votre séance",
            intro_html: "Bonjour,<br><br>Nous sommes désolés de vous informer que la séance suivante a dû être annulée :".to_owned(),
            details: vec![
                ("Activité", echapper_html(activite)),
                ("Date", echapper_html(date)),
                ("Heure", echapper_html(heure)),
            ],
            encart: Some((
                TonBadge::Alerte,
                "Motif de l’annulation",
                echapper_html(motif),
            )),
            cta: Some(("Voir les prochaines séances", url.to_owned())),
        });

        self.envoyer(&adresse.into(), "Annulation de votre séance", texte, html)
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
        let contact = self.contact.to_string();
        let texte = format!(
            "Bonjour,\n\nVous avez été retiré de la séance de {activite} du {date} à {heure}.\n\nSi c’est une erreur, veuillez nous contacter à l’adresse {contact}.\n\nKineline"
        );
        let html = self.construire_html(GabaritEmail {
            badge: "Modification d’inscription",
            ton: TonBadge::Avertissement,
            titre: "Retrait de votre réservation",
            intro_html: "Bonjour,<br><br>Votre inscription à la séance ci-dessous a été retirée par l’équipe gestionnaire :".to_owned(),
            details: vec![
                ("Activité", echapper_html(activite)),
                ("Date", echapper_html(date)),
                ("Heure", echapper_html(heure)),
            ],
            encart: Some((
                TonBadge::Avertissement,
                "Besoin d’aide ?",
                format!(
                    "Si vous pensez qu’il s’agit d’une erreur, veuillez nous contacter à l’adresse <a href=\"mailto:{0}\" style=\"color:#092b38;font-weight:600;\">{0}</a>.",
                    echapper_html(&contact)
                ),
            )),
            cta: None,
        });

        self.envoyer(&adresse.into(), "Retrait de votre réservation", texte, html)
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
        let texte = format!(
            "Bonjour,\n\nUne place s’est libérée. Votre réservation pour {activite} le {date} à {horaire} est confirmée.\n\n{paiement}\n\nMes réservations : {url}/reservations\n\nKineline"
        );
        let html = self.construire_html(GabaritEmail {
            badge: "Liste d’attente — Place confirmée",
            ton: TonBadge::Confirmation,
            titre: "Une place s’est libérée !",
            intro_html: "Bonjour,<br><br>Bonne nouvelle : une place s’est libérée et votre réservation est désormais confirmée.".to_owned(),
            details: vec![
                ("Activité", echapper_html(activite)),
                ("Date", echapper_html(date)),
                ("Horaire", echapper_html(horaire)),
            ],
            encart: Some((
                TonBadge::Confirmation,
                "Modalité de paiement",
                echapper_html(&paiement),
            )),
            cta: Some(("Voir mes réservations", format!("{url}/reservations"))),
        });

        self.envoyer(&adresse.into(), "Votre place est confirmée", texte, html)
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
        let url = self.url_frontend.trim_end_matches('/');
        let texte = format!(
            "Bonjour,\n\nUne place s’est libérée pour {activite} le {date} à {horaire}. Aucun crédit utilisable ni accord pour le tarif à l’unité n’était disponible à ce moment. Votre demande a donc été retirée de la liste d’attente et la place a été libérée pour la personne suivante.\n\nKineline"
        );
        let html = self.construire_html(GabaritEmail {
            badge: "Liste d’attente",
            ton: TonBadge::Avertissement,
            titre: "Votre demande en liste d’attente",
            intro_html: "Bonjour,<br><br>Une place s’est libérée pour la séance ci-dessous, mais votre inscription n’a pas pu être finalisée automatiquement.".to_owned(),
            details: vec![
                ("Activité", echapper_html(activite)),
                ("Date", echapper_html(date)),
                ("Horaire", echapper_html(horaire)),
            ],
            encart: Some((
                TonBadge::Avertissement,
                "Raison du retrait",
                "Aucun crédit utilisable ni accord pour le tarif à l’unité n’était disponible à ce moment. Votre demande a été retirée de la liste d’attente et la place a été proposée à la personne suivante.".to_owned(),
            )),
            cta: Some(("Consulter les abonnements", format!("{url}/abonnements"))),
        });

        self.envoyer(&adresse.into(), "Votre demande en liste d’attente", texte, html)
            .await
    }

    fn construire_html(&self, gabarit: GabaritEmail<'_>) -> String {
        let lignes_details = gabarit
            .details
            .into_iter()
            .map(|(label, valeur)| {
                format!(
                    "<tr>\
                       <td style=\"padding:8px 0;color:#64748b;font-size:14px;width:36%;vertical-align:top;\">{label}</td>\
                       <td style=\"padding:8px 0;color:#102a36;font-size:14px;font-weight:600;vertical-align:top;\">{valeur}</td>\
                     </tr>"
                )
            })
            .collect::<String>();

        let bloc_encart = gabarit
            .encart
            .map(|(ton, titre, contenu)| {
                format!(
                    "<div style=\"margin-top:20px;padding:14px 16px;border-radius:8px;{styles}\">\
                       <div style=\"font-size:13px;font-weight:700;margin-bottom:4px;\">{titre}</div>\
                       <div style=\"font-size:14px;line-height:1.5;\">{contenu}</div>\
                     </div>",
                    styles = ton.styles_encart(),
                    titre = echapper_html(titre),
                )
            })
            .unwrap_or_default();

        let bloc_cta = gabarit
            .cta
            .map(|(libelle, url)| {
                format!(
                    "<div style=\"margin-top:24px;\">\
                       <a href=\"{url}\" style=\"display:inline-block;background:#092b38;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px;\">{libelle}</a>\
                     </div>",
                    url = echapper_html(&url),
                    libelle = echapper_html(libelle),
                )
            })
            .unwrap_or_default();

        let contact = echapper_html(&self.contact.to_string());

        format!(
            "<!DOCTYPE html>\
             <html lang=\"fr\">\
             <head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1.0\"></head>\
             <body style=\"margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#102a36;\">\
               <table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" style=\"max-width:600px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;\">\
                 <tr>\
                   <td style=\"background:#092b38;padding:22px 32px;\">\
                     <div style=\"color:#ffffff;font-size:20px;font-weight:700;letter-spacing:0.04em;\">KINELINE</div>\
                     <div style=\"color:#94a3b8;font-size:12px;margin-top:2px;\">Centre aquatique &amp; bien-être</div>\
                   </td>\
                 </tr>\
                 <tr>\
                   <td style=\"padding:28px 32px;\">\
                     <span style=\"display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;{badge_styles}\">{badge}</span>\
                     <h1 style=\"margin:14px 0 12px;font-size:22px;line-height:1.3;color:#092b38;\">{titre}</h1>\
                     <p style=\"margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;\">{intro}</p>\
                     <table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 18px;\">\
                       {lignes_details}\
                     </table>\
                     {bloc_encart}\
                     {bloc_cta}\
                   </td>\
                 </tr>\
                 <tr>\
                   <td style=\"background:#f8fafc;padding:18px 32px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b;\">\
                     Cet e-mail a été envoyé automatiquement par <strong>Kineline</strong>.<br>\
                     Une question ? Contactez-nous à <a href=\"mailto:{contact}\" style=\"color:#092b38;text-decoration:underline;\">{contact}</a>.\
                   </td>\
                 </tr>\
               </table>\
             </body>\
             </html>",
            badge_styles = gabarit.ton.styles_badge(),
            badge = echapper_html(gabarit.badge),
            titre = echapper_html(gabarit.titre),
            intro = gabarit.intro_html,
        )
    }

    async fn envoyer(
        &self,
        destinataire: &Mailbox,
        sujet: &str,
        texte: String,
        html: String,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let message = Message::builder()
            .from(self.expediteur.clone())
            .to(destinataire.clone())
            .subject(sujet)
            .multipart(MultiPart::alternative_plain_html(texte, html))?;

        tokio::time::timeout(Duration::from_secs(15), self.transport.send(message)).await??;
        Ok(())
    }
}

fn echapper_html(texte: &str) -> String {
    let mut resultat = String::with_capacity(texte.len());
    for caractere in texte.chars() {
        match caractere {
            '&' => resultat.push_str("&amp;"),
            '<' => resultat.push_str("&lt;"),
            '>' => resultat.push_str("&gt;"),
            '"' => resultat.push_str("&quot;"),
            '\'' => resultat.push_str("&#39;"),
            _ => resultat.push(caractere),
        }
    }
    resultat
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

#[cfg(test)]
mod tests {
    use super::*;

    fn service_test() -> ServiceNotifications {
        ServiceNotifications {
            transport: AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous("127.0.0.1")
                .port(1025)
                .build(),
            expediteur: "Kineline <notifications@kineline.test>".parse().unwrap(),
            gestionnaire: "gestionnaire@kineline.test".parse().unwrap(),
            contact: "info@kineline.be".parse().unwrap(),
            url_frontend: "http://localhost:4200".to_owned(),
        }
    }

    #[test]
    fn echappe_les_caracteres_html_dangereux() {
        assert_eq!(
            echapper_html("<script>alert(\"x\" & 'y')</script>"),
            "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;"
        );
    }

    #[test]
    fn construit_email_html_multipart_avec_details_et_cta() {
        let service = service_test();
        let html = service.construire_html(GabaritEmail {
            badge: "Confirmation",
            ton: TonBadge::Confirmation,
            titre: "Votre réservation est confirmée",
            intro_html: "Bonjour <strong>Alice</strong>,".to_owned(),
            details: vec![
                ("Activité", echapper_html("Aquabike")),
                ("Date", echapper_html("12/12/2026")),
            ],
            encart: Some((
                TonBadge::Alerte,
                "Motif",
                echapper_html("Maintenance <bassin>"),
            )),
            cta: Some((
                "Consulter",
                "http://localhost:4200/annulation-reservation#abc".to_owned(),
            )),
        });

        assert!(html.contains("KINELINE"));
        assert!(html.contains("Votre réservation est confirmée"));
        assert!(html.contains("Aquabike"));
        assert!(html.contains("Maintenance &lt;bassin&gt;"));
        assert!(html.contains("http://localhost:4200/annulation-reservation#abc"));
        assert!(html.contains("info@kineline.be"));

        let message = Message::builder()
            .from(service.expediteur)
            .to(service.gestionnaire)
            .subject("Test")
            .multipart(MultiPart::alternative_plain_html("Texte".to_owned(), html))
            .expect("le message multipart doit être valide");
        let brut = String::from_utf8(message.formatted()).unwrap();
        assert!(brut.contains("text/plain"));
        assert!(brut.contains("text/html"));
    }
}
