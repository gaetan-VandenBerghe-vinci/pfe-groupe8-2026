import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { SouscriptionAbonnementDemo } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import { FormuleAffichee, SECTIONS_FORFAITS, SectionForfait } from './abonnements-catalogue';
import { LangueService, type MessageTraduisible } from '../../services/langue.service';

type EtatPaiement =
  | { statut: 'saisie' }
  | { statut: 'en_cours' }
  | { statut: 'valide'; resultat: SouscriptionAbonnementDemo }
  | { statut: 'erreur'; message: MessageTraduisible };

@Component({
  selector: 'app-acheter-abonnement',
  imports: [RouterLink],
  templateUrl: './acheter-abonnement.html',
  styleUrl: './acheter-abonnement.scss',
})
export class AcheterAbonnement {
  protected readonly langue = inject(LangueService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private redirectionTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.redirectionTimer !== null) {
        clearTimeout(this.redirectionTimer);
      }
    });
  }

  private readonly codeActivite = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('activite') ?? '')),
    { initialValue: this.route.snapshot.paramMap.get('activite') ?? '' },
  );

  protected readonly section = computed<SectionForfait | null>(() => {
    const code = this.codeActivite();
    return SECTIONS_FORFAITS.find((item) => item.code === code) ?? null;
  });

  protected readonly formules = computed<FormuleAffichee[]>(() =>
    (this.section()?.formules ?? []).filter((formule) => formule.nombreSeance > 1),
  );

  protected readonly formuleSelectionneeCle = signal<string | null>(null);
  protected readonly etat = signal<EtatPaiement>({ statut: 'saisie' });
  protected readonly connexionRequise = signal(false);

  protected readonly formuleSelectionnee = computed<FormuleAffichee | null>(() => {
    const liste = this.formules();
    if (liste.length === 0) return null;
    const cle = this.formuleSelectionneeCle();
    return liste.find((formule) => formule.cle === cle) ?? liste[0];
  });

  protected selectionnerFormule(cle: string): void {
    this.formuleSelectionneeCle.set(cle);
    if (this.etat().statut === 'erreur') {
      this.etat.set({ statut: 'saisie' });
    }
  }

  protected payerEnLigne(): void {
    const section = this.section();
    const formule = this.formuleSelectionnee();
    if (!section || !formule || this.etat().statut === 'en_cours') return;

    if (!this.auth.isAuthenticated()) {
      this.connexionRequise.set(true);
      return;
    }

    this.connexionRequise.set(false);
    this.etat.set({ statut: 'en_cours' });
    this.aqualine
      .souscrireAbonnementDemo(section.code, formule.nombreSeance, formule.dureeJours)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resultat) => {
          this.etat.set({ statut: 'valide', resultat });
          this.redirectionTimer = setTimeout(() => {
            void this.router.navigateByUrl('/abonnements');
          }, 3000);
        },
        error: (err: unknown) => {
          this.etat.set({
            statut: 'erreur',
            message: this.messageErreur(err),
          });
        },
      });
  }

  private messageErreur(err: unknown): MessageTraduisible {
    if (err instanceof HttpErrorResponse) {
      if (typeof err.error === 'object' && err.error && typeof err.error.message === 'string') {
        return { texte: err.error.message };
      }
      if (err.status === 404) {
        return {
          texte:
            'Endpoint introuvable (404) : redémarrez le serveur backend pour activer la route.',
        };
      }
      if (err.status === 0) {
        return { texte: 'Serveur backend inaccessible : vérifiez qu’il est bien démarré.' };
      }
      return {
        texte: 'Impossible d’activer l’abonnement (erreur {1}). Veuillez réessayer.',
        parametres: { 1: err.status },
      };
    }
    return { texte: 'Impossible d’activer l’abonnement pour le moment. Veuillez réessayer.' };
  }
}
