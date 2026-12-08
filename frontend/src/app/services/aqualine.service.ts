import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AccompagnantReservation,
  AnnulationInvite,
  AttenteSeance,
  CoordonneesInvite,
  CreditsReservation,
  ActiviteCatalogue,
  CheckoutAbonnement,
  EtatPaiementAbonnement,
  JourFerie,
  ModePaiement,
  ModifierPresenceEtudiant,
  MonAbonnement,
  PeriodeFermetureCalendrier,
  PresenceEtudiant,
  Reservation,
  ReservationAnnulee,
  ReservationCreee,
  ReservationInviteCreee,
  ReservationUnitaireCreee,
  Seance,
  SouscriptionAbonnementDemo,
  InscriptionInviteEtudiantCreee,
} from '../models/aqualine.model';
import { API_BASE_URL } from './api-url';
@Injectable({ providedIn: 'root' })
export class AqualineService {
  private readonly http = inject(HttpClient);

  getSeances(activite: string, du: string, au: string): Observable<Seance[]> {
    return this.http.get<Seance[]>(`${API_BASE_URL}/seances`, { params: { activite, du, au } });
  }

  listerSeancesEtudiant(du: string, au: string): Observable<Seance[]> {
    return this.http.get<Seance[]>(`${API_BASE_URL}/seances`, { params: { du, au } });
  }

  listerPresencesEtudiant(seanceId: number): Observable<PresenceEtudiant[]> {
    return this.http.get<PresenceEtudiant[]>(
      `${API_BASE_URL}/etudiant/seances/${seanceId}/presences`,
    );
  }

  inscrireInviteEtudiant(
    seanceId: number,
    nom: string,
  ): Observable<InscriptionInviteEtudiantCreee> {
    return this.http.post<InscriptionInviteEtudiantCreee>(
      `${API_BASE_URL}/etudiant/seances/${seanceId}/presences`,
      { nom },
    );
  }

  modifierPresenceEtudiant(
    seanceId: number,
    inscriptionId: number,
    modification: ModifierPresenceEtudiant,
  ): Observable<void> {
    return this.http.patch<void>(
      `${API_BASE_URL}/etudiant/seances/${seanceId}/presences/${inscriptionId}`,
      modification,
    );
  }

  getSeancesReservables(activite: string, du: string, au: string): Observable<Seance[]> {
    return this.http.get<Seance[]>(`${API_BASE_URL}/reservations/seances`, {
      params: { activite, du, au },
    });
  }

  getJoursFeries(du: string, au: string): Observable<JourFerie[]> {
    return this.http.get<JourFerie[]>(`${API_BASE_URL}/seances/jours-feries`, {
      params: { du, au },
    });
  }

  getPeriodesFermeture(du: string, au: string): Observable<PeriodeFermetureCalendrier[]> {
    return this.http.get<PeriodeFermetureCalendrier[]>(`${API_BASE_URL}/seances/fermetures`, {
      params: { du, au },
    });
  }

  obtenirMesReservations(): Observable<Reservation[]> {
    return this.http.get<Reservation[]>(`${API_BASE_URL}/reservations`);
  }

  obtenirMesAttentes(): Observable<AttenteSeance[]> {
    return this.http.get<AttenteSeance[]>(`${API_BASE_URL}/reservations/liste-attente`);
  }

  rejoindreListeAttente(seanceId: number, tarifAccepteCentimes: number | null): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/reservations/liste-attente/${seanceId}`, {
      tarif_accepte_centimes: tarifAccepteCentimes,
    });
  }

  quitterListeAttente(seanceId: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/reservations/liste-attente/${seanceId}`);
  }

  obtenirCreditsReservation(seanceId: number): Observable<CreditsReservation> {
    return this.http.get<CreditsReservation>(`${API_BASE_URL}/reservations/credits`, {
      params: { seance_id: seanceId },
    });
  }

  getCatalogueAbonnements(): Observable<ActiviteCatalogue[]> {
    return this.http.get<ActiviteCatalogue[]>(`${API_BASE_URL}/abonnements`);
  }

  acheterAbonnement(abonnementId: number, seanceId: number): Observable<CheckoutAbonnement> {
    return this.http.post<CheckoutAbonnement>(`${API_BASE_URL}/abonnements`, {
      abonnement_id: abonnementId,
      seance_id: seanceId,
    });
  }

  simulerPaiementAbonnement(
    abonnementId: number,
    seanceId: number,
    modePaiement: ModePaiement,
  ): Observable<EtatPaiementAbonnement> {
    return this.http.post<EtatPaiementAbonnement>(`${API_BASE_URL}/abonnements/simulation`, {
      abonnement_id: abonnementId,
      seance_id: seanceId,
      mode_paiement: modePaiement,
    });
  }

  simulerPaiementReservation(inscriptionId: number, jeton?: string): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/reservations/paiement/simulation`, {
      inscription_seance_id: inscriptionId,
      ...(jeton ? { jeton } : {}),
    });
  }

  obtenirEtatPaiementAbonnement(paiementAbonnementId: number): Observable<EtatPaiementAbonnement> {
    return this.http.get<EtatPaiementAbonnement>(
      `${API_BASE_URL}/abonnements/paiements/${paiementAbonnementId}`,
    );
  }

  souscrireAbonnementDemo(
    activite: string,
    nombreSeance: number,
    dureeJours: number,
  ): Observable<SouscriptionAbonnementDemo> {
    return this.http.post<SouscriptionAbonnementDemo>(`${API_BASE_URL}/abonnements/demo`, {
      activite,
      nombre_seance: nombreSeance,
      duree_jours: dureeJours,
    });
  }

  obtenirMesAbonnements(): Observable<MonAbonnement[]> {
    return this.http.get<MonAbonnement[]>(`${API_BASE_URL}/abonnements/mes`);
  }

  creerReservation(seanceId: number): Observable<ReservationCreee> {
    return this.http.post<ReservationCreee>(`${API_BASE_URL}/reservations`, {
      seance_id: seanceId,
    });
  }

  reserverSansAbonnement(seanceId: number): Observable<ReservationUnitaireCreee> {
    return this.http.post<ReservationUnitaireCreee>(`${API_BASE_URL}/reservations/sans-abonnement`, {
      seance_id: seanceId,
    });
  }

  reserverCommeInvite(
    seanceId: number,
    coordonnees: CoordonneesInvite,
    accompagnant?: AccompagnantReservation,
  ): Observable<ReservationInviteCreee> {
    return this.http.post<ReservationInviteCreee>(`${API_BASE_URL}/reservations/invite`, {
      seance_id: seanceId,
      ...coordonnees,
      ...(accompagnant ? { accompagnant } : {}),
    });
  }

  reserverDuo(
    seanceId: number,
    utiliserCredit: boolean,
    accompagnant: AccompagnantReservation,
  ): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/reservations/duo`, {
      seance_id: seanceId,
      utiliser_credit: utiliserCredit,
      accompagnant,
    });
  }

  consulterAnnulationInvite(jeton: string): Observable<AnnulationInvite> {
    return this.http.post<AnnulationInvite>(`${API_BASE_URL}/reservations/invite/consultation`, {
      jeton,
    });
  }

  annulerReservationInvite(jeton: string, inscriptionId?: number): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/reservations/invite/annulation`, {
      jeton,
      ...(inscriptionId === undefined ? {} : { inscription_seance_id: inscriptionId }),
    });
  }

  annulerReservation(seanceId: number): Observable<ReservationAnnulee> {
    return this.http.delete<ReservationAnnulee>(`${API_BASE_URL}/reservations/${seanceId}`);
  }

  annulerInscription(inscriptionId: number): Observable<ReservationAnnulee> {
    return this.http.delete<ReservationAnnulee>(
      `${API_BASE_URL}/reservations/inscriptions/${inscriptionId}`,
    );
  }
}
