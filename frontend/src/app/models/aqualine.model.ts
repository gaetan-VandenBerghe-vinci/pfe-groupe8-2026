export type EtatSeance = 'planifiee' | 'annulee' | 'terminee';
export type TypeReservation = 'abonnement' | 'one_shot';
export type ModePaiement = 'en_ligne' | 'cash_comptoir';

export interface Seance {
  seance_id: number;
  activite: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
  etat: EtatSeance;
  motif_annulation: string | null;
  places_max: number;
  places_restantes: number;
}

export interface PresenceEtudiant {
  inscription_seance_id: number;
  nom: string;
  present: boolean;
  paiement_effectue: boolean;
}

export type ModifierPresenceEtudiant = { present: boolean } | { paiement_effectue: true };

export interface InscriptionInviteEtudiantCreee {
  inscription_seance_id: number;
}

export interface Reservation {
  inscription_seance_id: number;
  seance_id: number;
  activite: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
  etat: EtatSeance;
  motif_annulation: string | null;
  reservation_annulee: boolean;
  annulation_possible: boolean;
  inscrite_le: string;
  prix_unitaire_centimes: number | null;
  nom_accompagnant?: string | null;
}

export interface AttenteSeance {
  seance_id: number;
  activite: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
}

export interface CreditsReservation {
  abonnement_valide: boolean;
  seances_restantes: number;
  code_erreur: string | null;
  tarif_unitaire_centimes: number | null;
}

export interface FormuleAbonnement {
  abonnement_id: number;
  nombre_seance: number;
  prix_centimes: number;
  duree_jours: number;
}

export interface ActiviteCatalogue {
  code: string;
  nom: string;
  formules: FormuleAbonnement[];
}

export interface CheckoutAbonnement {
  paiement_abonnement_id: number;
  checkout_url: string;
}

export interface EtatPaiementAbonnement {
  statut: 'en_attente' | 'en_attente_comptoir' | 'paye' | 'echoue' | 'annule' | 'expire';
  reservation_effectuee: boolean | null;
  code_erreur: string | null;
  activite: string;
}

export interface SouscriptionAbonnementDemo {
  activite: string;
  nombre_seance: number;
  date_debut: string;
  date_fin: string;
}

export interface MonAbonnement {
  ligne_abonnement_id: number;
  activite_code: string;
  activite_nom: string;
  seances_total: number;
  seances_restantes: number;
  date_debut: string;
  date_fin: string;
  statut: string;
}

export interface ReservationCreee {
  inscription_seance_id: number;
  seance_id: number;
  seances_restantes: number;
}

export interface ReservationAnnulee {
  seance_id: number;
  seances_restantes: number | null;
}

export interface CoordonneesInvite {
  nom: string;
  email: string;
}

export interface AccompagnantReservation {
  nom: string;
  tarif_unitaire_centimes: number;
}

export interface ReservationUnitaireCreee {
  inscription_seance_id: number;
  jeton_annulation?: string;
}

export interface ReservationInviteCreee extends ReservationUnitaireCreee {
  email_envoye: boolean;
  jeton_annulation: string;
}

export interface AnnulationInvite {
  activite: string;
  date_seance: string;
  heure_debut: string;
  annulation_possible: boolean;
  reservation_annulee: boolean;
  participants?: ParticipantAnnulationInvite[];
}

export interface ParticipantAnnulationInvite {
  inscription_seance_id: number;
  nom: string;
  annulation_possible: boolean;
  reservation_annulee: boolean;
}

export interface JourFerie {
  date: string;
  nom: string;
}

export interface PeriodeFermetureCalendrier {
  date_debut: string;
  date_fin: string;
  motif: string;
}

export interface NotificationItem {
  id: number;
  destinataire: 'Client' | 'Gestionnaire';
  message: string;
  heure: string;
}
