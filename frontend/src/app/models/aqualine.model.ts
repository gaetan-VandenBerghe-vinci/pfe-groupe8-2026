export type EtatSeance = 'planifiee' | 'annulee' | 'terminee';
export type TypeReservation = 'abonnement' | 'one_shot';
export type ModePaiement = 'en_ligne' | 'cash_comptoir';

export interface Seance {
  seance_id: number;
  jour: string;
  date: string;
  heure: string;
  etat: EtatSeance;
  motif_annulation?: string | null;
  places_max: number;
  participants: string[];
}

export interface NotificationItem {
  id: number;
  destinataire: 'Client' | 'Gestionnaire';
  message: string;
  heure: string;
}