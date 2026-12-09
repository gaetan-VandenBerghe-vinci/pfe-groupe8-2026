import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { ModifierPresenceEtudiant, PresenceEtudiant, Seance } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import { construireSemaine, localiserSemaine, maintenantABruxelles } from '../calendrier-semaines';
import { LangueService, type MessageTraduisible } from '../../services/langue.service';

@Component({
  selector: 'app-etudiant',
  imports: [ReactiveFormsModule],
  templateUrl: './etudiant.html',
  styleUrl: './etudiant.scss',
})
export class Etudiant {
  protected readonly langue = inject(LangueService);
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly titreInscrits = viewChild<ElementRef<HTMLHeadingElement>>('titreInscrits');

  protected readonly decalage = signal(0);
  protected readonly seances = signal<Seance[]>([]);
  protected readonly seanceId = signal<number | null>(null);
  protected readonly jourSelectionne = signal<string | null>(null);
  protected readonly presences = signal<PresenceEtudiant[]>([]);
  protected readonly etatSeances = signal<'chargement' | 'charge' | 'erreur'>('chargement');
  protected readonly etatPresences = signal<'chargement' | 'charge' | 'erreur'>('charge');
  protected readonly erreurSeances = signal<string | null>(null);
  protected readonly erreurPresences = signal<string | null>(null);
  protected readonly erreurOperation = signal<string | null>(null);
  protected readonly messageSucces = signal<MessageTraduisible | null>(null);
  protected readonly operationEnCours = signal(false);

  protected readonly semaine = computed(() =>
    localiserSemaine(
      construireSemaine(maintenantABruxelles().date, this.decalage()),
      this.langue.localeDate(),
    ),
  );
  protected readonly joursAvecSeances = computed(() =>
    this.semaine().jours.map((jour) => ({
      ...jour,
      nombreSeances: this.seances().filter((seance) => seance.date === jour.date).length,
    })),
  );
  protected readonly seancesDuJour = computed(() =>
    this.seances().filter((seance) => seance.date === this.jourSelectionne()),
  );
  protected readonly seanceSelectionnee = computed(
    () => this.seances().find((seance) => seance.seance_id === this.seanceId()) ?? null,
  );
  protected readonly formulaireInvite = new FormGroup({
    nom: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50), Validators.pattern(/\S/)],
    }),
    prenom: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50), Validators.pattern(/\S/)],
    }),
  });
  private requeteSeances = 0;
  private requetePresences = 0;

  constructor() {
    afterNextRender(() => this.titrePage().nativeElement.focus({ preventScroll: true }));
    this.chargerSeances();
  }

  protected changerSemaine(delta: -1 | 1): void {
    this.decalage.update((value) => value + delta);
    this.seanceId.set(null);
    this.jourSelectionne.set(null);
    this.presences.set([]);
    this.chargerSeances();
  }

  protected choisirJour(date: string): void {
    if (this.operationEnCours() || this.jourSelectionne() === date) return;

    this.jourSelectionne.set(date);
    const seance =
      this.seancesDuJour().find((item) => item.etat === 'planifiee') ??
      this.seancesDuJour()[0] ??
      null;
    this.seanceId.set(seance?.seance_id ?? null);
    this.presences.set([]);
    this.erreurOperation.set(null);
    this.messageSucces.set(null);
    if (seance) {
      this.chargerPresences(seance.seance_id);
    } else {
      this.etatPresences.set('charge');
      this.erreurPresences.set(null);
    }
  }

  protected choisirSeance(seance: Seance): void {
    this.seanceId.set(seance.seance_id);
    this.erreurOperation.set(null);
    this.messageSucces.set(null);
    this.chargerPresences(seance.seance_id);
  }

  protected dateFormatee(date: string): string {
    return this.langue.date(date, 'full');
  }

  protected libelleActivite(activite: string): string {
    const libelles: Record<string, string> = {
      aquabike: 'Aquabike',
      aquagym: 'Aquagym',
      aquapower: 'Aquapower',
    };
    return libelles[activite] ?? activite;
  }

  protected modifierPresence(presence: PresenceEtudiant, present: boolean): void {
    if (presence.present === present) return;
    this.enregistrerPointage(presence.inscription_seance_id, { present }, 'Présence mise à jour.');
  }

  protected confirmerPaiement(presence: PresenceEtudiant): void {
    if (presence.paiement_effectue) return;
    this.enregistrerPointage(
      presence.inscription_seance_id,
      { paiement_effectue: true },
      'Paiement confirmé.',
    );
  }

  private enregistrerPointage(
    inscriptionId: number,
    modification: ModifierPresenceEtudiant,
    messageSucces: string,
  ): void {
    const seanceId = this.seanceId();
    if (seanceId === null || this.operationEnCours()) return;

    this.operationEnCours.set(true);
    this.erreurOperation.set(null);
    this.messageSucces.set(null);
    this.aqualine
      .modifierPresenceEtudiant(seanceId, inscriptionId, modification)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.operationEnCours.set(false);
          this.messageSucces.set({ texte: messageSucces });
          this.titreInscrits()?.nativeElement.focus({ preventScroll: true });
          this.chargerPresences(seanceId);
        },
        error: (error: unknown) => {
          this.operationEnCours.set(false);
          this.erreurOperation.set(this.messageErreur(error));
        },
      });
  }

  protected inscrireInvite(): void {
    const seance = this.seanceSelectionnee();
    if (!seance || this.operationEnCours()) return;
    if (this.formulaireInvite.invalid) {
      this.formulaireInvite.markAllAsTouched();
      return;
    }

    const nom = this.formulaireInvite.controls.nom.value.trim();
    const prenom = this.formulaireInvite.controls.prenom.value.trim();
    if (!nom) {
      this.formulaireInvite.controls.nom.setErrors({ whitespace: true });
      return;
    }
    if (!prenom) {
      this.formulaireInvite.controls.prenom.setErrors({ whitespace: true });
      return;
    }
    const nomComplet = `${prenom} ${nom}`;

    this.operationEnCours.set(true);
    this.erreurOperation.set(null);
    this.messageSucces.set(null);
    this.aqualine
      .inscrireInviteEtudiant(seance.seance_id, nomComplet)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.operationEnCours.set(false);
          this.formulaireInvite.reset();
          this.seances.update((items) =>
            items.map((item) =>
              item.seance_id === seance.seance_id
                ? { ...item, places_restantes: Math.max(0, item.places_restantes - 1) }
                : item,
            ),
          );
          this.messageSucces.set({
            texte: '{1} a été inscrit à la séance.',
            parametres: { 1: nomComplet },
          });
          this.chargerPresences(seance.seance_id);
        },
        error: (error: unknown) => {
          this.operationEnCours.set(false);
          this.erreurOperation.set(this.messageErreur(error));
        },
      });
  }

  protected reessayerSeances(): void {
    this.chargerSeances();
  }

  protected reessayerPresences(): void {
    const seanceId = this.seanceId();
    if (seanceId !== null) this.chargerPresences(seanceId);
  }

  private chargerSeances(): void {
    const requete = ++this.requeteSeances;
    const { du, au } = this.semaine();
    this.etatSeances.set('chargement');
    this.erreurSeances.set(null);
    this.aqualine
      .listerSeancesEtudiant(du, au)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (seances) => {
          if (requete !== this.requeteSeances) return;
          this.seances.set(seances);
          this.etatSeances.set('charge');
          const selection = seances.find((seance) => seance.seance_id === this.seanceId());
          const prochaineSeance =
            selection ??
            seances.find((seance) => seance.etat === 'planifiee') ??
            seances[0] ??
            null;
          this.jourSelectionne.set(
            prochaineSeance?.date ??
              this.semaine().jours.find((jour) => jour.aujourdhui)?.date ??
              this.semaine().du,
          );
          this.seanceId.set(prochaineSeance?.seance_id ?? null);
          if (prochaineSeance) {
            this.chargerPresences(prochaineSeance.seance_id);
          } else {
            this.presences.set([]);
            this.etatPresences.set('charge');
          }
        },
        error: (error: unknown) => {
          if (requete !== this.requeteSeances) return;
          this.etatSeances.set('erreur');
          this.erreurSeances.set(this.messageErreur(error));
        },
      });
  }

  private chargerPresences(seanceId: number): void {
    const requete = ++this.requetePresences;
    this.etatPresences.set('chargement');
    this.erreurPresences.set(null);
    this.aqualine
      .listerPresencesEtudiant(seanceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (presences) => {
          if (requete !== this.requetePresences || this.seanceId() !== seanceId) return;
          this.presences.set(presences);
          this.etatPresences.set('charge');
        },
        error: (error: unknown) => {
          if (requete !== this.requetePresences || this.seanceId() !== seanceId) return;
          this.etatPresences.set('erreur');
          this.erreurPresences.set(this.messageErreur(error));
        },
      });
  }

  private messageErreur(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 401) {
        this.auth.logout();
        void this.router.navigate(['/connexion'], {
          queryParams: { returnUrl: '/etudiant' },
        });
        return 'Votre session a expiré. Reconnectez-vous.';
      }
      if (error.status === 403) return 'Cet espace est réservé aux comptes étudiants.';
      if (error.status === 404) return 'Cette séance ou cette inscription n’existe plus.';
      if (error.status === 409) {
        return 'La séance est complète, annulée ou passée. Actualisez la page et réessayez.';
      }
      if (error.status === 0) {
        return 'Le serveur est indisponible. Vérifiez votre connexion et réessayez.';
      }
    }
    return 'Une erreur est survenue. Réessayez.';
  }
}
