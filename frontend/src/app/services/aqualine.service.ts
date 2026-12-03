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

@Injectable({ providedIn: 'root' })
export class AqualineService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = 'http://localhost:3000';

  getSeances(activite: string, du: string, au: string): Observable<Seance[]> {
    return this.http.get<Seance[]>(`${this.apiUrl}/seances`, { params: { activite, du, au } });
  }

  getJoursFeries(du: string, au: string): Observable<JourFerie[]> {
    return this.http.get<JourFerie[]>(`${this.apiUrl}/seances/jours-feries`, {
      params: { du, au },
    });
  }

  obtenirReservationsTemporaires(): Observable<Reservation[]> {
    return this.http.get<Reservation[]>(`${this.apiUrl}/reservations/temporaire`);
  }

  obtenirCreditsReservationTemporaire(seanceId: number): Observable<CreditsReservation> {
    return this.http.get<CreditsReservation>(`${this.apiUrl}/reservations/temporaire/credits`, {
      params: { seance_id: seanceId },
    });
  }

  creerReservationTemporaire(seanceId: number): Observable<ReservationCreee> {
    return this.http.post<ReservationCreee>(`${this.apiUrl}/reservations/temporaire`, {
      seance_id: seanceId,
    });
  }
}
