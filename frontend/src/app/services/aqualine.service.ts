import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CreditsReservation,
  JourFerie,
  Reservation,
  ReservationAnnulee,
  ReservationCreee,
  Seance,
} from '../models/aqualine.model';
import { API_BASE_URL } from './api-url';
@Injectable({ providedIn: 'root' })
export class AqualineService {
  private readonly http = inject(HttpClient);

  getSeances(activite: string, du: string, au: string): Observable<Seance[]> {
    return this.http.get<Seance[]>(`${API_BASE_URL}/seances`, { params: { activite, du, au } });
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

  obtenirMesReservations(): Observable<Reservation[]> {
    return this.http.get<Reservation[]>(`${API_BASE_URL}/reservations`);
  }

  obtenirCreditsReservation(seanceId: number): Observable<CreditsReservation> {
    return this.http.get<CreditsReservation>(`${API_BASE_URL}/reservations/credits`, {
      params: { seance_id: seanceId },
    });
  }

  creerReservation(seanceId: number): Observable<ReservationCreee> {
    return this.http.post<ReservationCreee>(`${API_BASE_URL}/reservations`, {
      seance_id: seanceId,
    });
  }

  annulerReservation(seanceId: number): Observable<ReservationAnnulee> {
    return this.http.delete<ReservationAnnulee>(`${API_BASE_URL}/reservations/${seanceId}`);
  }
}
