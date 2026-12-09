import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { EtatPaiementAbonnement, ModePaiement } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { texteErreurReservation } from '../seances/reservation-textes';
import { LangueService } from '../../services/langue.service';

type ContextePaiement =
  | {
      type: 'reservation';
      montantCentimes: number;
      inscriptionId: number | null;
      jeton?: string;
    }
  | {
      type: 'abonnement';
      montantCentimes: number;
      abonnementId: number;
      seanceId: number;
      activite: string;
    };

type EtatPagePaiement = 'pret' | 'envoi' | 'termine' | 'erreur';

@Component({
  selector: 'app-paiement',
  imports: [RouterLink],
  templateUrl: './paiement.html',
  styleUrl: './paiement.scss',
})
export class Paiement {
  protected readonly langue = inject(LangueService);
  private readonly router = inject(Router);
  private readonly aqualine = inject(AqualineService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly contexte = signal<ContextePaiement | null>(null);
  protected readonly montantFormate = computed(() => {
    const contexte = this.contexte();
    return contexte ? this.langue.prix(contexte.montantCentimes) : null;
  });
  protected readonly etat = signal<EtatPagePaiement>('erreur');
  protected readonly modePaiement = signal<ModePaiement | null>(null);
  protected readonly resultatAbonnement = signal<EtatPaiementAbonnement | null>(null);
  private readonly erreurPaiement = signal<{ texte: string } | { code: string }>({
    texte: 'Le montant à payer est introuvable.',
  });
  protected readonly messageErreur = computed(() => {
    const erreur = this.erreurPaiement();
    return 'code' in erreur ? this.erreurCode(erreur.code) : this.langue.t(erreur.texte);
  });

  constructor() {
    const state: unknown =
      this.router.getCurrentNavigation()?.extras.state ?? window.history.state;
    if (typeof state !== 'object' || state === null) return;

    const montantCentimes: unknown = Reflect.get(state, 'montantCentimes');
    if (
      typeof montantCentimes !== 'number' ||
      !Number.isSafeInteger(montantCentimes) ||
      montantCentimes < 0
    ) {
      return;
    }

    const type: unknown = Reflect.get(state, 'type');
    let contexte: ContextePaiement;
    if (type === 'abonnement') {
      const abonnementId: unknown = Reflect.get(state, 'abonnementId');
      const seanceId: unknown = Reflect.get(state, 'seanceId');
      const activite: unknown = Reflect.get(state, 'activite');
      if (
        typeof abonnementId !== 'number' ||
        !Number.isSafeInteger(abonnementId) ||
        abonnementId <= 0 ||
        typeof seanceId !== 'number' ||
        !Number.isSafeInteger(seanceId) ||
        seanceId <= 0 ||
        typeof activite !== 'string' ||
        !activite
      ) {
        return;
      }
      contexte = { type, montantCentimes, abonnementId, seanceId, activite };
    } else {
      const inscriptionId: unknown = Reflect.get(state, 'inscriptionId');
      const jeton: unknown = Reflect.get(state, 'jeton');
      contexte = {
        type: 'reservation',
        montantCentimes,
        inscriptionId:
          typeof inscriptionId === 'number' &&
          Number.isSafeInteger(inscriptionId) &&
          inscriptionId > 0
            ? inscriptionId
            : null,
        jeton: typeof jeton === 'string' ? jeton : undefined,
      };
    }

    this.contexte.set(contexte);
    this.etat.set('pret');
  }

  protected payer(mode: ModePaiement): void {
    const contexte = this.contexte();
    if (!contexte || this.etat() !== 'pret') return;

    this.modePaiement.set(mode);
    if (contexte.type === 'reservation') {
      if (mode === 'cash_comptoir') {
        this.etat.set('termine');
        return;
      }
      if (contexte.inscriptionId === null) return;

      this.etat.set('envoi');
      this.aqualine
        .simulerPaiementReservation(contexte.inscriptionId, contexte.jeton)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => this.etat.set('termine'),
          error: (error: unknown) => this.afficherErreur(error),
        });
      return;
    }

    this.etat.set('envoi');
    this.aqualine
      .simulerPaiementAbonnement(contexte.abonnementId, contexte.seanceId, mode)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resultat) => {
          if (resultat.statut !== 'paye' && resultat.statut !== 'en_attente_comptoir') {
            this.erreurPaiement.set({ texte: 'Le paiement simulé n’a pas pu être confirmé.' });
            this.etat.set('erreur');
            return;
          }
          this.resultatAbonnement.set(resultat);
          this.etat.set('termine');
        },
        error: (error: unknown) => this.afficherErreur(error),
      });
  }

  protected retour(): string[] {
    const contexte = this.contexte();
    return contexte?.type === 'abonnement' ? ['/seances', contexte.activite] : ['/'];
  }

  protected erreurCode(code: string): string {
    return texteErreurReservation(code, this.langue.langueReservation());
  }

  private afficherErreur(error: unknown): void {
    this.erreurPaiement.set(this.erreur(error));
    this.etat.set('erreur');
  }

  private erreur(error: unknown): { texte: string } | { code: string } {
    if (error instanceof HttpErrorResponse && typeof error.error === 'object' && error.error) {
      const code: unknown = Reflect.get(error.error, 'code');
      if (typeof code === 'string') {
        if (code === 'simulation_indisponible') {
          return { texte: 'La simulation de paiement est uniquement disponible en développement.' };
        }
        return { code };
      }
    }
    return { texte: 'Le paiement n’a pas pu être enregistré. Réessayez.' };
  }
}
