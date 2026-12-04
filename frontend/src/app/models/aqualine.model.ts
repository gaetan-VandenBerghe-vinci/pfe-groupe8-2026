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
}

export interface Reservation {
  seance_id: number;
  activite: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
  etat: EtatSeance;
  motif_annulation: string | null;
  reservation_annulee: boolean;
  annulable: boolean;
  inscrite_le: string;
}

export interface JourFerie {
  date: string;
  nom: string;
}

export interface NotificationItem {
  id: number;
  destinataire: 'Client' | 'Gestionnaire';
  message: string;
  heure: string;
}
