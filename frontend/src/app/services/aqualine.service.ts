import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { JourFerie, Reservation, Seance } from '../models/aqualine.model';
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

  obtenirMesReservations(): Observable<Reservation[]> {
    return this.http.get<Reservation[]>(`${API_BASE_URL}/reservations`);
  }

  annulerReservation(seanceId: number): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/reservations/${seanceId}/annulation`, null);
  }
}
