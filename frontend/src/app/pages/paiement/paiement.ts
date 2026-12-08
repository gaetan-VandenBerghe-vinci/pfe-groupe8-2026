import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

@Component({
  selector: 'app-paiement',
  imports: [RouterLink],
  templateUrl: './paiement.html',
  styleUrl: './paiement.scss',
})
export class Paiement {
  private readonly router = inject(Router);
  protected readonly montantCentimes = signal<number | null>(null);
  protected readonly montantFormate = signal<string | null>(null);

  constructor() {
    const state: unknown =
      this.router.getCurrentNavigation()?.extras.state ?? window.history.state;
    if (typeof state !== 'object' || state === null) return;

    const montant: unknown = Reflect.get(state, 'montantCentimes');
    if (typeof montant !== 'number' || !Number.isSafeInteger(montant) || montant < 0) return;

    this.montantCentimes.set(montant);
    this.montantFormate.set(
      new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' }).format(montant / 100),
    );
  }
}
