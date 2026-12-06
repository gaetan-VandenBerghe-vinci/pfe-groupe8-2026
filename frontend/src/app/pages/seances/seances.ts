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
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  Observable,
  Subject,
  catchError,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  takeUntil,
} from 'rxjs';
import {
  CreditsReservation,
  PeriodeFermetureCalendrier,
  Seance,
} from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import { obtenirTextesReservation, texteErreurReservation } from './reservation-textes';

type EtatConfirmation =
  | { etat: 'ferme' }
  | { etat: 'chargement' }
  | { etat: 'pret'; credits: CreditsReservation }
  | { etat: 'invite'; erreur?: string }
  | { etat: 'envoi' }
  | { etat: 'succes'; emailEnvoye?: boolean }
  | { etat: 'erreur'; code: string };

const nomsActivites = new Map([
  ['aquabike', 'Aquabike'],
  ['aquagym', 'Aquagym'],
  ['aquapower', 'Aquapower'],
]);

const horlogeBruxelles = new Intl.DateTimeFormat('fr-BE', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const formatSemaine = new Intl.DateTimeFormat('fr-BE', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const formatJour = new Intl.DateTimeFormat('fr-BE', {
  timeZone: 'UTC',
  weekday: 'long',
});

const formatDate = new Intl.DateTimeFormat('fr-BE', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

function maintenantABruxelles() {
  const parties = Object.fromEntries(
    horlogeBruxelles.formatToParts(new Date()).map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parties['year']}-${parties['month']}-${parties['day']}`,
    heure: `${parties['hour']}:${parties['minute']}`,
  };
}

function grouperSeances(seances: Seance[]) {
  const maintenant = maintenantABruxelles();
  const jours = new Map<string, Seance[]>();

  for (const seance of seances) {
    if (
      seance.etat === 'terminee' ||
      seance.date < maintenant.date ||
      (seance.date === maintenant.date && seance.heure_debut < maintenant.heure)
    ) {
      continue;
    }

    const seancesDuJour = jours.get(seance.date) ?? [];
    seancesDuJour.push(seance);
    jours.set(seance.date, seancesDuJour);
  }

  return jours;
}

function grouperMotifsFermeture(
  fermetures: PeriodeFermetureCalendrier[],
  jours: { date: string }[],
): Map<string, string[]> {
  const motifsParJour = new Map<string, string[]>();
  for (const jour of jours) {
    const motifs = fermetures
      .filter((fermeture) => fermeture.date_debut <= jour.date && jour.date <= fermeture.date_fin)
      .map((fermeture) => fermeture.motif);
    if (motifs.length > 0) {
      motifsParJour.set(jour.date, motifs);
    }
  }
  return motifsParJour;
}

@Component({
  selector: 'app-seances',
  imports: [RouterLink, ReactiveFormsModule],
  templateUrl: './seances.html',
  styleUrl: './seances.scss',
})
export class Seances {
  private readonly route = inject(ActivatedRoute);
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fermetureDialogue = new Subject<void>();
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly dialogue = viewChild.required<ElementRef<HTMLDialogElement>>('dialogue');
  private readonly parametres = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  protected readonly activite = computed(() => this.parametres().get('activite') ?? '');
  protected readonly nomActivite = computed(() => nomsActivites.get(this.activite()));
  protected readonly decalage = signal(0);
  protected readonly seanceSelectionnee = signal<Seance | null>(null);
  protected readonly confirmation = signal<EtatConfirmation>({ etat: 'ferme' });
  protected readonly textes = obtenirTextesReservation();
  protected readonly connecte = this.auth.isAuthenticated;
  protected readonly formulaireInvite = new FormGroup({
    nom: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100), Validators.pattern(/\S/)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(254), Validators.email],
    }),
  });
  private readonly actualisation = signal(0);

  protected readonly semaine = computed(() => {
    // Les dates UTC servent de calendrier, après avoir déterminé le jour civil à Bruxelles.
    const aujourdhui = maintenantABruxelles().date;
    const lundi = new Date(aujourdhui);
    const joursDepuisLundi = (lundi.getUTCDay() + 6) % 7;
    lundi.setUTCDate(lundi.getUTCDate() - joursDepuisLundi + this.decalage() * 7);
    const dimanche = new Date(lundi);
    dimanche.setUTCDate(dimanche.getUTCDate() + 6);

    return {
      du: lundi.toISOString().slice(0, 10),
      au: dimanche.toISOString().slice(0, 10),
      libelle: formatSemaine.formatRange(lundi, dimanche),
      jours: Array.from({ length: 7 }, (_, index) => {
        const jour = new Date(lundi);
        jour.setUTCDate(jour.getUTCDate() + index);
        const date = jour.toISOString().slice(0, 10);
        return {
          date,
          libelle: formatJour.format(jour),
          numero: jour.getUTCDate(),
          aujourdhui: date === aujourdhui,
        };
      }),
    };
  });

  private readonly requete = computed(() => {
    if (!this.nomActivite()) return null;

    const { du, au } = this.semaine();
    return {
      activite: this.activite(),
      du,
      au,
      jours: this.semaine().jours,
      actualisation: this.actualisation(),
    };
  });

  protected readonly planning = toSignal(
    toObservable(this.requete).pipe(
      switchMap((requete) => {
        if (!requete) return of({ etat: 'chargement' } as const);

        const { activite, du, au, jours } = requete;
        return forkJoin({
          seances: this.aqualine.getSeancesReservables(activite, du, au),
          joursFeries: this.aqualine.getJoursFeries(du, au),
          fermetures: this.aqualine.getPeriodesFermeture(du, au),
          reservations: this.auth.isAuthenticated()
            ? this.aqualine.obtenirMesReservations()
            : of([]),
        }).pipe(
          map(
            ({ seances, joursFeries, fermetures, reservations }) =>
              ({
                etat: 'charge',
                jours: grouperSeances(seances),
                joursFeries: new Map(joursFeries.map(({ date, nom }) => [date, nom])),
                fermetures: grouperMotifsFermeture(fermetures, jours),
                seancesReservees: new Set(
                  reservations
                    .filter((reservation) => !reservation.reservation_annulee)
                    .map((reservation) => reservation.seance_id),
                ),
              }) as const,
          ),
          startWith({ etat: 'chargement' } as const),
          catchError(() => of({ etat: 'erreur' } as const)),
        );
      }),
    ),
    { initialValue: { etat: 'chargement' } as const },
  );

  constructor() {
    afterNextRender(() => this.titrePage().nativeElement.focus({ preventScroll: true }));
  }

  protected changerSemaine(delta: number): void {
    this.decalage.update((decalage) => Math.max(0, decalage + delta));
  }

  protected dateFormatee(date: string): string {
    return formatDate.format(new Date(`${date}T00:00:00Z`));
  }

  protected ouvrirConfirmation(seance: Seance): void {
    this.seanceSelectionnee.set(seance);
    const connecte = this.connecte();
    this.formulaireInvite.reset();
    this.confirmation.set({ etat: connecte ? 'chargement' : 'invite' });
    if (!this.dialogue().nativeElement.open) {
      this.dialogue().nativeElement.showModal();
    }

    if (!connecte) return;

    this.aqualine
      .obtenirCreditsReservation(seance.seance_id)
      .pipe(takeUntil(this.fermetureDialogue), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (credits) => this.confirmation.set({ etat: 'pret', credits }),
        error: (error: unknown) =>
          this.confirmation.set({ etat: 'erreur', code: this.codeErreur(error) }),
      });
  }

  protected fermerConfirmation(): void {
    if (this.confirmation().etat !== 'envoi' && this.dialogue().nativeElement.open) {
      this.dialogue().nativeElement.close();
    }
  }

  protected annulerFermeture(event: Event): void {
    if (this.confirmation().etat === 'envoi') event.preventDefault();
  }

  protected dialogueFerme(): void {
    this.fermetureDialogue.next();
    this.seanceSelectionnee.set(null);
    this.confirmation.set({ etat: 'ferme' });
  }

  protected confirmerReservation(sansAbonnement = false): void {
    const seance = this.seanceSelectionnee();
    const etat = this.confirmation();
    if (
      !seance ||
      etat.etat !== 'pret' ||
      sansAbonnement === etat.credits.abonnement_valide ||
      (!sansAbonnement && etat.credits.seances_restantes < 1)
    ) {
      return;
    }

    const requete = sansAbonnement
      ? this.aqualine.reserverSansAbonnement(seance.seance_id).pipe(map(() => undefined))
      : this.aqualine.creerReservation(seance.seance_id).pipe(map(() => undefined));
    this.enregistrerReservation(requete);
  }

  protected confirmerReservationInvite(): void {
    const seance = this.seanceSelectionnee();
    if (!seance || this.confirmation().etat !== 'invite') return;
    if (this.formulaireInvite.invalid) {
      this.formulaireInvite.markAllAsTouched();
      return;
    }
    const { nom, email } = this.formulaireInvite.getRawValue();
    this.enregistrerReservation(
      this.aqualine
        .reserverCommeInvite(seance.seance_id, { nom: nom.trim(), email: email.trim() })
        .pipe(map((reponse) => reponse.email_envoye)),
      true,
    );
  }

  private enregistrerReservation(requete: Observable<boolean | undefined>, invite = false): void {
    this.confirmation.set({ etat: 'envoi' });
    requete.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (emailEnvoye) => {
        this.confirmation.set({ etat: 'succes', emailEnvoye });
        this.actualisation.update((value) => value + 1);
      },
      error: (error: unknown) => {
        const code = this.codeErreur(error);
        this.confirmation.set(invite ? { etat: 'invite', erreur: code } : { etat: 'erreur', code });
      },
    });
  }

  protected peutConfirmer(): boolean {
    const seance = this.seanceSelectionnee();
    const etat = this.confirmation();
    return (
      seance !== null &&
      seance.etat === 'planifiee' &&
      seance.places_restantes > 0 &&
      etat.etat === 'pret' &&
      etat.credits.abonnement_valide &&
      etat.credits.seances_restantes > 0
    );
  }

  protected erreurReservation(code: string | null | undefined): string {
    return texteErreurReservation(code);
  }

  protected codeErreurCredits(): string | null {
    const etat = this.confirmation();
    return etat.etat === 'pret' ? etat.credits.code_erreur : null;
  }

  private codeErreur(error: unknown): string {
    if (error instanceof HttpErrorResponse && typeof error.error === 'object' && error.error) {
      const code: unknown = Reflect.get(error.error, 'code');
      if (typeof code === 'string') return code;
    }
    return 'generique';
  }
}
