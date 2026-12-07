import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { switchMap, takeWhile, timer } from 'rxjs';
import { AqualineService } from '../../services/aqualine.service';
import { EtatPaiementAbonnement } from '../../models/aqualine.model';
import { texteErreurReservation } from '../seances/reservation-textes';

type EtatPagePaiement =
  | { etat: 'chargement' }
  | { etat: 'attente' }
  | { etat: 'termine'; paiement: EtatPaiementAbonnement }
  | { etat: 'erreur'; code: string };

@Component({
  selector: 'app-paiement-retour',
  imports: [RouterLink],
  templateUrl: './paiement-retour.html',
  styleUrl: './paiement-retour.scss',
})
export class PaiementRetour {
  private readonly route = inject(ActivatedRoute);
  private readonly aqualine = inject(AqualineService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly etat = signal<EtatPagePaiement>({ etat: 'chargement' });
  protected readonly returnUrl = signal<string | null>(null);

  constructor() {
    const paiementId = Number(this.route.snapshot.queryParamMap.get('commande_id'));
    if (!Number.isSafeInteger(paiementId) || paiementId <= 0) {
      this.etat.set({ etat: 'erreur', code: 'paiement_introuvable' });
      return;
    }
    this.returnUrl.set(`/paiement/retour?commande_id=${paiementId}`);

    timer(0, 2_000)
      .pipe(
        switchMap(() => this.aqualine.obtenirEtatPaiementAbonnement(paiementId)),
        takeWhile((paiement) => paiement.statut === 'en_attente', true),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (paiement) => {
          if (paiement.statut === 'en_attente') {
            this.etat.set({ etat: 'attente' });
          } else {
            this.etat.set({ etat: 'termine', paiement });
          }
        },
        error: (error: unknown) =>
          this.etat.set({ etat: 'erreur', code: this.codeErreur(error) }),
      });
  }

  protected erreur(code: string | null): string {
    return texteErreurReservation(code);
  }

  private codeErreur(error: unknown): string {
    if (error instanceof HttpErrorResponse && typeof error.error === 'object' && error.error) {
      const code: unknown = Reflect.get(error.error, 'code');
      if (typeof code === 'string') return code;
    }
    return 'generique';
  }
}
