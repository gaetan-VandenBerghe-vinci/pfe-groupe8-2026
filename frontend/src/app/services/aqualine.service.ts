import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CreditsReservation,
  JourFerie,
  Reservation,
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

  getJoursFeries(du: string, au: string): Observable<JourFerie[]> {
    return this.http.get<JourFerie[]>(`${API_BASE_URL}/seances/jours-feries`, {
      params: { du, au },
    });
  }

  obtenirReservationsTemporaires(): Observable<Reservation[]> {
    return this.http.get<Reservation[]>(`${API_BASE_URL}/reservations/temporaire`);
  }

    obtenirCreditsReservationTemporaire(seanceId: number): Observable<CreditsReservation> {
    return this.http.get<CreditsReservation>(`${API_BASE_URL}/reservations/temporaire/credits`, {
      params: { seance_id: seanceId },
    });
  }

  creerReservationTemporaire(seanceId: number): Observable<ReservationCreee> {
    return this.http.post<ReservationCreee>(`${API_BASE_URL}/reservations/temporaire`, {
      seance_id: seanceId,
    });
  }
}
