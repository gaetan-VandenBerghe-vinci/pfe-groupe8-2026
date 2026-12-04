import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface ProfilGestionnaire {
  admin_id: number;
  nom: string;
  prenom: string;
  email: string;
}

@Injectable({ providedIn: 'root' })
export class GestionnaireService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = 'http://localhost:3000/gestionnaire/auth';
  private readonly options = { withCredentials: true };

  connexion(email: string, motDePasse: string): Observable<ProfilGestionnaire> {
    return this.http.post<ProfilGestionnaire>(
      `${this.apiUrl}/login`,
      { email, mot_de_passe: motDePasse },
      this.options,
    );
  }

  profil(): Observable<ProfilGestionnaire> {
    return this.http.get<ProfilGestionnaire>(`${this.apiUrl}/me`, this.options);
  }

  deconnexion(): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/logout`, {}, this.options);
  }
}
