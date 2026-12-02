import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, of } from 'rxjs';
import { Seance } from '../models/aqualine.model';

@Injectable({ providedIn: 'root' })
export class AqualineService {
  private http = inject(HttpClient);
  private apiUrl = 'http://localhost:8080';

  getSeances(): Observable<Seance[]> {
    return this.http.get<Seance[]>(`${this.apiUrl}/seances`).pipe(
      catchError(() => of(this.getSeancesInitiales()))
    );
  }

  // Données issues du planning Aquabike du PDF (11 cours / semaine, 45 min)
  getSeancesInitiales(): Seance[] {
    return [
      { seance_id: 1, jour: 'Lundi', date: '2026-12-07', heure: '18h30 - 19h15', etat: 'planifiee', places_max: 16, participants: ['Sylvie Roobaert', 'Farina'] },
      { seance_id: 2, jour: 'Lundi', date: '2026-12-07', heure: '19h30 - 20h15', etat: 'planifiee', places_max: 16, participants: ['Chantal', 'Nancy'] },
      { seance_id: 3, jour: 'Lundi', date: '2026-12-07', heure: '20h15 - 21h00', etat: 'planifiee', places_max: 16, participants: [] },
      { seance_id: 4, jour: 'Mercredi', date: '2026-12-09', heure: '17h45 - 18h30', etat: 'planifiee', places_max: 16, participants: ['Sabrina'] },
      { seance_id: 5, jour: 'Mercredi', date: '2026-12-09', heure: '18h30 - 19h15', etat: 'planifiee', places_max: 16, participants: ['Zinya'] },
      { seance_id: 6, jour: 'Mercredi', date: '2026-12-09', heure: '19h30 - 20h15', etat: 'planifiee', places_max: 16, participants: [] },
      { seance_id: 7, jour: 'Mercredi', date: '2026-12-09', heure: '20h15 - 21h00', etat: 'planifiee', places_max: 16, participants: [] },
      { seance_id: 8, jour: 'Vendredi', date: '2026-12-11', heure: '12h30 - 13h15', etat: 'planifiee', places_max: 16, participants: ['Hélène', 'Pauline'] },
      { seance_id: 9, jour: 'Samedi', date: '2026-12-12', heure: '09h00 - 09h45', etat: 'planifiee', places_max: 16, participants: ['Myriam'] },
      { seance_id: 10, jour: 'Samedi', date: '2026-12-12', heure: '09h45 - 10h30', etat: 'planifiee', places_max: 16, participants: ['Sylvie Roobaert'] },
      { seance_id: 11, jour: 'Samedi', date: '2026-12-12', heure: '10h30 - 11h15', etat: 'planifiee', places_max: 16, participants: ['Dolorès', 'Ballant'] },
    ];
  }
}