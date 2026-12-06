const textes = {
  fr: {
    reserver: 'Réserver',
    reserverSansAbonnement: 'Réserver sans abonnement',
    nomInvite: 'Nom',
    nomInviteInvalide: 'Indiquez votre nom.',
    emailInvite: 'Adresse e-mail',
    emailInviteInvalide: 'Indiquez une adresse e-mail valide.',
    connexionAbonnement: 'Se connecter pour utiliser un abonnement',
    emailConfirmation: 'Le lien d’annulation figure dans votre e-mail de confirmation.',
    emailConfirmationEchec:
      'Le mail de confirmation n’a pas pu être envoyé. Contactez Kineline pour modifier votre réservation.',
    dejaReservee: 'Déjà réservée',
    complete: 'Complet',
    annulee: 'Annulée',
    placesRestantes: 'Places restantes',
    confirmerTitre: 'Confirmer votre réservation',
    activite: 'Activité',
    date: 'Date',
    heure: 'Heure',
    creditsRestants: 'Séances restantes sur votre abonnement',
    chargerCredits: 'Vérification de votre abonnement…',
    confirmer: 'Confirmer la réservation',
    connexion: 'Connectez-vous pour réserver.',
    annulerReservation: 'Annuler la réservation',
    confirmerAnnulation: 'Voulez-vous annuler cette inscription ?',
    conserverReservation: 'Conserver la réservation',
    confirmerAnnulationAction: 'Confirmer l’annulation',
    annulationEnCours: 'Annulation en cours…',
    annulationSucces: 'Réservation annulée.',
    fermer: 'Fermer',
    reserverUnePlace: 'Une place sera réservée pour vous.',
    chargement: 'Chargement…',
    succes: 'Votre réservation est confirmée.',
    erreurs: {
      seance_introuvable: 'Cette séance n’existe plus.',
      seance_annulee: 'Cette séance a été annulée.',
      seance_passee: 'Cette séance a déjà commencé.',
      seance_complete: 'Cette séance est complète. Choisissez un autre créneau.',
      deja_reservee: 'Vous avez déjà réservé cette séance.',
      inscription_introuvable: 'Cette réservation active n’existe plus.',
      filtres_invalides: 'La période demandée est invalide.',
      auth_requise: 'Connectez-vous pour réserver une séance.',
      periode_fermeture: 'Aucune réservation n’est possible pendant cette période de fermeture.',
      abonnement_absent: 'Vous ne possédez pas d’abonnement.',
      abonnement_expire: 'Votre abonnement ne couvre pas la date de cette séance.',
      abonnement_epuise: 'Il ne reste plus de séance sur votre abonnement.',
      abonnement_invalide: 'Vous n’avez pas d’abonnement valable pour cette activité.',
      abonnement_utilisable:
        'Un abonnement couvre cette séance. Rouvrez la réservation pour utiliser un crédit.',
      coordonnees_invite_invalides: 'Vérifiez votre nom et votre adresse e-mail.',
      annulation_trop_tard: 'Le délai d’annulation est dépassé.',
      erreur_interne: 'La réservation n’a pas pu être traitée. Réessayez plus tard.',
      generique: 'Une erreur est survenue. Réessayez plus tard.',
    },
  },
  nl: {
    reserver: 'Reserveren',
    reserverSansAbonnement: 'Reserveren zonder abonnement',
    nomInvite: 'Naam',
    nomInviteInvalide: 'Vul uw naam in.',
    emailInvite: 'E-mailadres',
    emailInviteInvalide: 'Vul een geldig e-mailadres in.',
    connexionAbonnement: 'Meld u aan om een abonnement te gebruiken',
    emailConfirmation: 'De annuleringslink staat in uw bevestigingsmail.',
    emailConfirmationEchec:
      'De bevestigingsmail kon niet worden verzonden. Neem contact op met Kineline om uw reservatie te wijzigen.',
    dejaReservee: 'Al gereserveerd',
    complete: 'Volzet',
    annulee: 'Les geannuleerd',
    placesRestantes: 'Vrije plaatsen',
    confirmerTitre: 'Uw reservatie bevestigen',
    activite: 'Activiteit',
    date: 'Datum',
    heure: 'Uur',
    creditsRestants: 'Resterende beurten op uw abonnement',
    chargerCredits: 'Uw abonnement controleren…',
    confirmer: 'Reservatie bevestigen',
    connexion: 'Meld u aan om te reserveren.',
    annulerReservation: 'Reservatie annuleren',
    confirmerAnnulation: 'Wilt u deze reservatie annuleren?',
    conserverReservation: 'Reservatie behouden',
    confirmerAnnulationAction: 'Annulering bevestigen',
    annulationEnCours: 'Annulering bezig…',
    annulationSucces: 'Reservatie geannuleerd.',
    fermer: 'Sluiten',
    reserverUnePlace: 'Er wordt een plaats voor u gereserveerd.',
    chargement: 'Laden…',
    succes: 'Uw reservatie is bevestigd.',
    erreurs: {
      seance_introuvable: 'Deze les bestaat niet meer.',
      seance_annulee: 'Deze les werd geannuleerd.',
      seance_passee: 'Deze les is al begonnen.',
      seance_complete: 'Deze les is volzet. Kies een ander tijdstip.',
      deja_reservee: 'U hebt deze les al gereserveerd.',
      inscription_introuvable: 'Deze actieve reservatie bestaat niet meer.',
      filtres_invalides: 'De gevraagde periode is ongeldig.',
      auth_requise: 'Meld u aan om een les te reserveren.',
      periode_fermeture: 'Reserveren is niet mogelijk tijdens deze sluitingsperiode.',
      abonnement_absent: 'U hebt geen abonnement.',
      abonnement_expire: 'Uw abonnement is niet geldig op de datum van deze les.',
      abonnement_epuise: 'Er zijn geen beurten meer op uw abonnement.',
      abonnement_invalide: 'U hebt geen geldig abonnement voor deze activiteit.',
      abonnement_utilisable:
        'Een abonnement dekt deze les. Open de reservatie opnieuw om een beurt te gebruiken.',
      coordonnees_invite_invalides: 'Controleer uw naam en e-mailadres.',
      annulation_trop_tard: 'De annuleringstermijn is verstreken.',
      erreur_interne: 'Uw reservatie kon niet worden verwerkt. Probeer later opnieuw.',
      generique: 'Er is een fout opgetreden. Probeer later opnieuw.',
    },
  },
} as const;

export type LangueReservation = keyof typeof textes;

export function obtenirTextesReservation(langue: LangueReservation = 'fr') {
  return textes[langue];
}

export function texteErreurReservation(
  code: string | null | undefined,
  langue: LangueReservation = 'fr',
): string {
  const erreurs = textes[langue].erreurs;
  const traduction = Object.entries(erreurs).find(([cle]) => cle === code)?.[1];
  if (traduction) {
    return traduction;
  }
  return erreurs.generique;
}
