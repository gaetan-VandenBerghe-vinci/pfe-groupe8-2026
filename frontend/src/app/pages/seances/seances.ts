import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, startWith, switchMap, throwError } from 'rxjs';
import {
  CreditsReservation,
  FormuleAbonnement,
  Seance,
} from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import { obtenirTextesReservation, texteErreurReservation } from './reservation-textes';

type EtatConfirmation =
  | { etat: 'ferme' }
  | { etat: 'chargement' }
  | { etat: 'choix'; formules: FormuleAbonnement[]; formuleId: number | null }
  | { etat: 'pret'; credits: CreditsReservation }
  | { etat: 'envoi' }
  | { etat: 'succes'; message: string }
  | { etat: 'erreur'; code: string };

interface ChoixRetour {
  seanceId: number;
  date: string;
  abonnementId: number;
}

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

@Component({
  selector: 'app-seances',
  imports: [RouterLink],
  templateUrl: './seances.html',
  styleUrl: './seances.scss',
})
export class Seances {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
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
  private readonly actualisation = signal(0);
  private readonly choixRetour = this.lireChoixRetour();
  private retourTraite = false;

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
    return { activite: this.activite(), du, au, actualisation: this.actualisation() };
  });

  protected readonly planning = toSignal(
    toObservable(this.requete).pipe(
      switchMap((requete) => {
        if (!requete) return of({ etat: 'chargement' } as const);

        const { activite, du, au } = requete;
        return forkJoin({
          seances: this.aqualine.getSeancesReservables(activite, du, au),
          joursFeries: this.aqualine.getJoursFeries(du, au),
          reservations: this.auth.isAuthenticated()
            ? this.aqualine.obtenirMesReservations()
            : of([]),
        }).pipe(
          map(
            ({ seances, joursFeries, reservations }) =>
              ({
                etat: 'charge',
                jours: grouperSeances(seances),
                joursFeries: new Map(joursFeries.map(({ date, nom }) => [date, nom])),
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
    if (this.choixRetour) {
      this.decalage.set(this.decalagePourDate(this.choixRetour.date));
      this.actualisation.update((value) => value + 1);
    }
    afterNextRender(() => this.titrePage().nativeElement.focus({ preventScroll: true }));
    effect(() => {
      this.planning();
      this.reprendreChoixRetour();
    });
  }

  protected changerSemaine(delta: number): void {
    this.decalage.update((decalage) => Math.max(0, decalage + delta));
  }

  protected dateFormatee(date: string): string {
    return formatDate.format(new Date(`${date}T00:00:00Z`));
  }

  protected ouvrirConfirmation(seance: Seance): void {
    this.seanceSelectionnee.set(seance);
    this.confirmation.set({ etat: 'chargement' });
    if (!this.dialogue().nativeElement.open) {
      this.dialogue().nativeElement.showModal();
    }

    if (!this.reservationsEnLigneAutorisees()) {
      this.confirmation.set({ etat: 'erreur', code: 'reservation_accueil' });
      return;
    }

    if (!this.auth.isAuthenticated()) {
      this.chargerChoixAbonnement(null);
      return;
    }

    this.aqualine
      .obtenirCreditsReservation(seance.seance_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (credits) => {
          if (credits.abonnement_valide) {
            this.confirmation.set({ etat: 'pret', credits });
          } else {
            this.chargerChoixAbonnement(null);
          }
        },
        error: (error: unknown) =>
          this.confirmation.set({ etat: 'erreur', code: this.codeErreur(error) }),
      });
  }

  protected choisirFormule(formuleId: number): void {
    const etat = this.confirmation();
    if (etat.etat !== 'choix' || !etat.formules.some((formule) => formule.abonnement_id === formuleId)) {
      return;
    }
    this.confirmation.set({ ...etat, formuleId });
  }

  protected continuerVersPaiement(): void {
    const seance = this.seanceSelectionnee();
    const etat = this.confirmation();
    const formule = etat.etat === 'choix'
      ? etat.formules.find((item) => item.abonnement_id === etat.formuleId)
      : undefined;
    if (!seance || !formule || !this.reservationsEnLigneAutorisees()) {
      return;
    }

    if (!this.auth.isAuthenticated()) {
      this.allerAConnexion(formule.abonnement_id, seance);
      return;
    }

    this.confirmation.set({ etat: 'envoi' });
    this.aqualine
      .acheterAbonnement(formule.abonnement_id, seance.seance_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ checkout_url }) => {
          if (!checkout_url.startsWith('https://')) {
            this.confirmation.set({ etat: 'erreur', code: 'paiement_invalide' });
            return;
          }
          window.location.assign(checkout_url);
        },
        error: (error: unknown) =>
          this.confirmation.set({ etat: 'erreur', code: this.codeErreur(error) }),
      });
  }

  protected fermerConfirmation(): void {
    if (this.dialogue().nativeElement.open) {
      this.dialogue().nativeElement.close();
    }
    this.dialogueFerme();
  }

  protected dialogueFerme(): void {
    this.seanceSelectionnee.set(null);
    this.confirmation.set({ etat: 'ferme' });
  }

  protected confirmerReservation(): void {
    const seance = this.seanceSelectionnee();
    const etat = this.confirmation();
    if (
      !seance ||
      etat.etat !== 'pret' ||
      !etat.credits.abonnement_valide ||
      etat.credits.seances_restantes < 1
    ) {
      return;
    }

    this.confirmation.set({ etat: 'envoi' });
    this.aqualine
      .creerReservation(seance.seance_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.confirmation.set({ etat: 'succes', message: this.textes.succes });
          this.actualisation.update((value) => value + 1);
        },
        error: (error: unknown) =>
          this.confirmation.set({ etat: 'erreur', code: this.codeErreur(error) }),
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

  protected dureeFormatee(formule: FormuleAbonnement): string {
    if (formule.duree_jours === 365) return `1 ${this.textes.an}`;
    if ([42, 105, 175].includes(formule.duree_jours)) {
      return `${formule.duree_jours / 7} ${this.textes.semaines}`;
    }
    return `${formule.duree_jours} ${this.textes.jours}`;
  }

  protected reservationsEnLigneAutorisees(): boolean {
    return !(
      maintenantABruxelles().date >= '2027-02-01' &&
      ['aquagym', 'aquapower'].includes(this.activite())
    );
  }

  protected prixFormate(formule: FormuleAbonnement): string {
    return new Intl.NumberFormat('fr-BE', {
      style: 'currency',
      currency: 'EUR',
    }).format(formule.prix_centimes / 100);
  }

  protected connexionRequise(): boolean {
    return !this.auth.isAuthenticated();
  }

  protected peutAcheterFormule(): boolean {
    const etat = this.confirmation();
    const seance = this.seanceSelectionnee();
    if (etat.etat !== 'choix' || !seance || etat.formuleId === null) return false;
    const formule = etat.formules.find((item) => item.abonnement_id === etat.formuleId);
    return (
      formule !== undefined &&
      this.reservationsEnLigneAutorisees() &&
      seance.etat === 'planifiee' &&
      seance.places_restantes > 0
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

  private chargerChoixAbonnement(formuleId: number | null): void {
    this.aqualine
      .getCatalogueAbonnements()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (activites) => {
          const activite = activites.find((item) => item.code === this.activite());
          const formules =
            activite?.formules.filter((formule) => formule.nombre_seance > 1) ?? [];
          this.confirmation.set({
            etat: 'choix',
            formules,
            formuleId:
              formuleId !== null &&
              formules.some((formule) => formule.abonnement_id === formuleId)
                ? formuleId
                : null,
          });
        },
        error: () =>
          this.confirmation.set({ etat: 'erreur', code: 'catalogue_indisponible' }),
      });
  }

  private lireChoixRetour(): ChoixRetour | null {
    const params = this.route.snapshot.queryParamMap;
    const seanceId = Number(params.get('seance_id'));
    const abonnementId = Number(params.get('abonnement_id'));
    const date = params.get('date');
    if (
      !Number.isSafeInteger(seanceId) ||
      seanceId <= 0 ||
      !Number.isSafeInteger(abonnementId) ||
      abonnementId <= 0 ||
      !date ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())
    ) {
      return null;
    }
    return { seanceId, date, abonnementId };
  }

  private decalagePourDate(date: string): number {
    const lundiChoisi = new Date(`${date}T00:00:00Z`);
    lundiChoisi.setUTCDate(lundiChoisi.getUTCDate() - ((lundiChoisi.getUTCDay() + 6) % 7));
    const lundiActuel = new Date(`${maintenantABruxelles().date}T00:00:00Z`);
    lundiActuel.setUTCDate(lundiActuel.getUTCDate() - ((lundiActuel.getUTCDay() + 6) % 7));
    return Math.max(
      0,
      Math.floor((lundiChoisi.getTime() - lundiActuel.getTime()) / 604_800_000),
    );
  }

  private reprendreChoixRetour(): void {
    if (
      this.retourTraite ||
      !this.choixRetour ||
      !this.auth.isAuthenticated() ||
      this.planning().etat !== 'charge'
    ) {
      return;
    }

    const planning = this.planning();
    if (planning.etat !== 'charge') return;
    const seance = [...planning.jours.values()]
      .flat()
      .find((item) => item.seance_id === this.choixRetour?.seanceId);
    if (!seance) return;

    this.retourTraite = true;
    this.seanceSelectionnee.set(seance);
    if (!this.dialogue().nativeElement.open) {
      this.dialogue().nativeElement.showModal();
    }
    this.confirmation.set({ etat: 'chargement' });
    this.chargerChoixAbonnement(this.choixRetour.abonnementId);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { seance_id: null, date: null, abonnement_id: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private allerAConnexion(abonnementId: number, seance: Seance): void {
    const returnUrl = this.router.serializeUrl(
      this.router.createUrlTree(['/seances', this.activite()], {
        queryParams: {
          seance_id: seance.seance_id,
          date: seance.date,
          abonnement_id: abonnementId,
        },
      }),
    );
    void this.router.navigate(['/connexion'], { queryParams: { returnUrl } });
  }
}
