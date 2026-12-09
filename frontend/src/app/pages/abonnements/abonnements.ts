import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MonAbonnement } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import { SECTIONS_FORFAITS } from './abonnements-catalogue';
import { LangueService } from '../../services/langue.service';

interface GroupeMesAbonnements {
  code: string;
  nom: string;
  abonnements: MonAbonnement[];
}

type EtatMesAbonnements =
  | { statut: 'chargement' }
  | { statut: 'erreur' }
  | { statut: 'charge'; abonnements: MonAbonnement[] };

const ORDRE_CATEGORIES = ['aquabike', 'aquapower', 'aquagym'];

@Component({
  selector: 'app-abonnements',
  imports: [RouterLink],
  templateUrl: './abonnements.html',
  styleUrl: './abonnements.scss',
})
export class Abonnements implements OnInit {
  protected readonly langue = inject(LangueService);
  protected readonly auth = inject(AuthService);
  private readonly aqualine = inject(AqualineService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly sections = SECTIONS_FORFAITS;
  protected readonly mesAbonnements = signal<EtatMesAbonnements>({ statut: 'chargement' });

  protected readonly groupesMesAbonnements = computed<GroupeMesAbonnements[]>(() => {
    const etat = this.mesAbonnements();
    if (etat.statut !== 'charge') return [];

    const parCategorie = new Map<string, GroupeMesAbonnements>();
    for (const abo of etat.abonnements) {
      const code = abo.activite_code.toLowerCase();
      let groupe = parCategorie.get(code);
      if (!groupe) {
        groupe = { code, nom: abo.activite_nom, abonnements: [] };
        parCategorie.set(code, groupe);
      }
      groupe.abonnements.push(abo);
    }

    return Array.from(parCategorie.values()).sort((a, b) => {
      const idxA = ORDRE_CATEGORIES.indexOf(a.code);
      const idxB = ORDRE_CATEGORIES.indexOf(b.code);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });
  });

  ngOnInit(): void {
    if (!this.auth.isAuthenticated()) {
      return;
    }

    this.aqualine
      .obtenirMesAbonnements()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (abonnements) => {
          this.mesAbonnements.set({ statut: 'charge', abonnements });
        },
        error: () => {
          this.mesAbonnements.set({ statut: 'erreur' });
        },
      });
  }

  protected libelleStatut(statut: string): string {
    switch (statut) {
      case 'ACTIF':
        return 'Actif';
      case 'EN_ATTENTE':
        return 'Prévu';
      case 'TERMINE':
        return 'Terminé';
      case 'SUSPENDU':
        return 'Suspendu';
      case 'ANNULE':
        return 'Annulé';
      default:
        return statut;
    }
  }
}
