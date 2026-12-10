import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AuthUser } from '../models/auth.model';
import { API_BASE_URL } from './api-url';

export type ProfilGestionnaire = AuthUser;

export type StatutAbonnementGestionnaire =
  'actif' | 'a_venir' | 'epuise' | 'expire' | 'suspendu' | 'en_attente' | 'annule';

export interface AbonnementGestionnaire {
  source: 'catalogue' | 'legacy';
  abonnement_id: number;
  client_id: number;
  nom: string;
  email: string;
  activite: string;
  seances_total: number;
  seances_restantes: number;
  date_debut: string;
  date_fin: string;
  statut: StatutAbonnementGestionnaire;
  jours_restants: number;
}

export type UniteProlongationAbonnement = 'jours' | 'mois' | 'annees';

export interface ResultatProlongationAbonnement {
  date_fin: string;
  statut: StatutAbonnementGestionnaire;
  jours_restants: number;
}

export interface SeanceGestionnaire {
  seance_id: number;
  activite: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
  places_max: number;
  places_restantes: number;
}

export interface SeanceAnnuleeGestionnaire {
  seance_id: number;
  activite: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
  motif_annulation: string | null;
  motif_blocage_reactivation: string | null;
}

export interface ClientGestionnaire {
  client_id: number;
  nom: string;
  email: string;
  role?: string;
  a_reservation_recente?: boolean;
}

export interface SuppressionClientGestionnaire {
  client_id: number;
  reservations_annulees: number;
}

export interface InscriptionGestionnaire {
  inscription_seance_id: number;
  client_id: number | null;
  nom: string;
  email: string;
  abonnement_utilise: boolean;
}

export interface ClientRetireGestionnaire {
  client_id: number;
  nom: string;
  email: string;
  date_retrait: string;
  abonnement_utilise: boolean;
}

export interface InscriptionCreeeGestionnaire {
  inscription_seance_id: number;
  seances_restantes: number | null;
}

export interface InscriptionRetireeGestionnaire {
  seances_restantes: number | null;
}

export interface PeriodeFermetureGestionnaire {
  periode_fermeture_id: number;
  date_debut: string;
  date_fin: string;
  motif: string;
}

export interface PeriodeFermetureRequete {
  date_debut: string;
  date_fin: string;
  motif: string;
}

export interface ResultatFermetureGestionnaire {
  seances_annulees: number;
  inscriptions_annulees: number;
  credits_restitues: number;
}

export interface StatistiquesActiviteGestionnaire {
  activite: string;
  seances_planifiees: number;
  seances_annulees: number;
  reservations: number;
  places_totales: number;
  taux_remplissage: number;
}

export type PeriodeStatistiquesGestionnaire =
  | 'aujourd_hui'
  | 'semaine'
  | 'mois'
  | '90_jours'
  | 'an';

export interface StatistiquesGestionnaire {
  periode_debut: string;
  periode_fin: string;
  seances_totales: number;
  seances_annulees: number;
  taux_annulation: number;
  reservations: number;
  places_totales: number;
  taux_remplissage: number;
  clients_total: number;
  clients_actifs: number;
  clients_inactifs: number;
  taux_inactivite: number;
  activites: StatistiquesActiviteGestionnaire[];
}

@Injectable({ providedIn: 'root' })
export class GestionnaireService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${API_BASE_URL}/gestionnaire/auth`;
  private readonly apiGestionnaireUrl = `${API_BASE_URL}/gestionnaire`;
  private readonly options = { withCredentials: true };

  profil(): Observable<ProfilGestionnaire> {
    return this.http.get<ProfilGestionnaire>(`${this.apiUrl}/me`, this.options);
  }

  deconnexion(): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/logout`, {}, this.options);
  }

  listerSeances(): Observable<SeanceGestionnaire[]> {
    return this.http.get<SeanceGestionnaire[]>(`${this.apiGestionnaireUrl}/seances`, this.options);
  }

  listerSeancesAnnulees(): Observable<SeanceAnnuleeGestionnaire[]> {
    return this.http.get<SeanceAnnuleeGestionnaire[]>(
      `${this.apiGestionnaireUrl}/seances/annulees`,
      this.options,
    );
  }

  reactiverSeance(idSeance: number): Observable<void> {
    return this.http.put<void>(
      `${this.apiGestionnaireUrl}/seances/${idSeance}/reactiver`,
      {},
      this.options,
    );
  }

  listerClients(
    periode: PeriodeStatistiquesGestionnaire = '90_jours',
  ): Observable<ClientGestionnaire[]> {
    if (periode === '90_jours') {
      return this.http.get<ClientGestionnaire[]>(`${this.apiGestionnaireUrl}/clients`, this.options);
    }
    return this.http.get<ClientGestionnaire[]>(`${this.apiGestionnaireUrl}/clients`, {
      ...this.options,
      params: { periode },
    });
  }

  supprimerClient(idClient: number): Observable<SuppressionClientGestionnaire> {
    return this.http.delete<SuppressionClientGestionnaire>(
      `${this.apiGestionnaireUrl}/clients/${idClient}`,
      this.options,
    );
  }

  listerAbonnements(): Observable<AbonnementGestionnaire[]> {
    return this.http.get<AbonnementGestionnaire[]>(
      `${this.apiGestionnaireUrl}/abonnements`,
      this.options,
    );
  }

  listerStatistiques(
    periode: PeriodeStatistiquesGestionnaire = '90_jours',
  ): Observable<StatistiquesGestionnaire> {
    if (periode === '90_jours') {
      return this.http.get<StatistiquesGestionnaire>(
        `${this.apiGestionnaireUrl}/statistiques`,
        this.options,
      );
    }
    return this.http.get<StatistiquesGestionnaire>(
      `${this.apiGestionnaireUrl}/statistiques`,
      { ...this.options, params: { periode } },
    );
  }

  prolongerAbonnement(
    source: AbonnementGestionnaire['source'],
    idAbonnement: number,
    quantite: number,
    unite: UniteProlongationAbonnement,
  ): Observable<ResultatProlongationAbonnement> {
    return this.http.put<ResultatProlongationAbonnement>(
      `${this.apiGestionnaireUrl}/abonnements/${source}/${idAbonnement}/prolonger`,
      { quantite, unite },
      this.options,
    );
  }

  listerInscriptions(idSeance: number): Observable<InscriptionGestionnaire[]> {
    return this.http.get<InscriptionGestionnaire[]>(
      `${this.apiGestionnaireUrl}/seances/${idSeance}/inscriptions`,
      this.options,
    );
  }

  listerClientsRetires(idSeance: number): Observable<ClientRetireGestionnaire[]> {
    return this.http.get<ClientRetireGestionnaire[]>(
      `${this.apiGestionnaireUrl}/seances/${idSeance}/inscriptions/annulees`,
      this.options,
    );
  }

  ajouterClient(
    idSeance: number,
    idClient: number,
    utiliserCredit: boolean,
  ): Observable<InscriptionCreeeGestionnaire> {
    return this.http.post<InscriptionCreeeGestionnaire>(
      `${this.apiGestionnaireUrl}/seances/${idSeance}/inscriptions`,
      { client_id: idClient, utiliser_credit: utiliserCredit },
      this.options,
    );
  }

  retirerClient(idInscription: number): Observable<InscriptionRetireeGestionnaire> {
    return this.http.delete<InscriptionRetireeGestionnaire>(
      `${this.apiGestionnaireUrl}/inscriptions/${idInscription}`,
      this.options,
    );
  }

  listerPeriodesFermeture(): Observable<PeriodeFermetureGestionnaire[]> {
    return this.http.get<PeriodeFermetureGestionnaire[]>(
      `${this.apiGestionnaireUrl}/fermetures`,
      this.options,
    );
  }

  creerPeriodeFermeture(
    periode: PeriodeFermetureRequete,
  ): Observable<ResultatFermetureGestionnaire> {
    return this.http.post<ResultatFermetureGestionnaire>(
      `${this.apiGestionnaireUrl}/fermetures`,
      periode,
      this.options,
    );
  }

  modifierPeriodeFermeture(
    idPeriode: number,
    periode: PeriodeFermetureRequete,
  ): Observable<ResultatFermetureGestionnaire> {
    return this.http.put<ResultatFermetureGestionnaire>(
      `${this.apiGestionnaireUrl}/fermetures/${idPeriode}`,
      periode,
      this.options,
    );
  }

  supprimerPeriodeFermeture(idPeriode: number): Observable<void> {
    return this.http.delete<void>(
      `${this.apiGestionnaireUrl}/fermetures/${idPeriode}`,
      this.options,
    );
  }
}
