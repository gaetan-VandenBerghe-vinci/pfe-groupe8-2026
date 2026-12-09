import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
  FormuleAbonnement,
  PeriodeFermetureCalendrier,
  ReservationInviteCreee,
  ReservationUnitaireCreee,
  Seance,
} from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import {
  construireSemaine,
  decalagePourDate,
  localiserSemaine,
  maintenantABruxelles,
} from '../calendrier-semaines';
import { obtenirTextesReservation, texteErreurReservation } from './reservation-textes';
import { LangueService } from '../../services/langue.service';

type EtatReservationSimple =
  | {
      etat: 'choix';
      formules: FormuleAbonnement[];
      formuleId: number | null;
      erreurCatalogue?: boolean;
    }
  | { etat: 'pret'; credits: CreditsReservation }
  | { etat: 'invite'; erreur?: string };

type EtatDuo = {
  etat: 'duo';
  retour: EtatReservationSimple;
  tarif: number;
  utiliserCredit: boolean;
  erreur?: string;
};

type EtatConfirmation =
  | EtatReservationSimple
  | EtatDuo
  | { etat: 'ferme' }
  | { etat: 'chargement' }
  | { etat: 'attente'; credits: CreditsReservation }
  | { etat: 'attente-confirmee' }
  | { etat: 'reservation-confirmee' }
  | {
      etat: 'duo-confirme';
      montant: number;
      creditUtilise: boolean;
      email?: ReservationInviteCreee;
    }
  | { etat: 'envoi' }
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
  imports: [NgTemplateOutlet, RouterLink, ReactiveFormsModule],
  templateUrl: './seances.html',
  styleUrl: './seances.scss',
})
export class Seances {
  protected readonly langue = inject(LangueService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly fermetureDialogue = new Subject<void>();
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly dialogue = viewChild.required<ElementRef<HTMLDialogElement>>('dialogue');
  private readonly titreDuo = viewChild<ElementRef<HTMLHeadingElement>>('titreDuo');
  private readonly parametres = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  protected readonly activite = computed(() => this.parametres().get('activite') ?? '');
  protected readonly nomActivite = computed(() => nomsActivites.get(this.activite()));
  protected readonly decalage = signal(0);
  protected readonly seanceSelectionnee = signal<Seance | null>(null);
  protected readonly confirmation = signal<EtatConfirmation>({ etat: 'ferme' });
  protected readonly montantReservationCentimes = signal<number | null>(null);
  protected readonly textesReservation = computed(() =>
    obtenirTextesReservation(this.langue.langueReservation()),
  );
  protected readonly connecte = this.auth.isAuthenticated;
  protected readonly accordTarifUnitaire = new FormControl(false, { nonNullable: true });
  protected readonly formulaireInvite = new FormGroup({
    prenom: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50), Validators.pattern(/\S/)],
    }),
    nom: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50), Validators.pattern(/\S/)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(254), Validators.email],
    }),
  });
  protected readonly nomAccompagnant = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(100), Validators.pattern(/\S/)],
  });
  protected readonly tarifDuoDisponible = computed(() => {
    const etat = this.confirmation();
    const seance = this.seanceSelectionnee();
    if (!seance || seance.places_restantes < 2) return null;
    switch (etat.etat) {
      case 'pret':
        return etat.credits.tarif_unitaire_centimes;
      case 'choix':
      case 'invite':
        return this.montantReservationCentimes();
      default:
        return null;
    }
  });
  private readonly actualisation = signal(0);
  private readonly choixRetour = this.lireChoixRetour();
  private retourTraite = false;

  private readonly periode = computed(() =>
    construireSemaine(maintenantABruxelles().date, this.decalage()),
  );

  protected readonly semaine = computed(() =>
    localiserSemaine(this.periode(), this.langue.localeDate()),
  );

  private readonly requete = computed(() => {
    if (!this.nomActivite()) return null;

    const { du, au, jours } = this.periode();
    return {
      activite: this.activite(),
      du,
      au,
      jours,
      actualisation: this.actualisation(),
      connecte: this.connecte(),
    };
  });

  protected readonly planning = toSignal(
    toObservable(this.requete).pipe(
      switchMap((requete) => {
        if (!requete) return of({ etat: 'chargement' } as const);

        const { activite, du, au, jours, connecte } = requete;
        return forkJoin({
          seances: this.aqualine.getSeancesReservables(activite, du, au),
          joursFeries: this.aqualine.getJoursFeries(du, au),
          fermetures: this.aqualine.getPeriodesFermeture(du, au),
          reservations: connecte ? this.aqualine.obtenirMesReservations() : of([]),
          attentes: connecte ? this.aqualine.obtenirMesAttentes() : of([]),
        }).pipe(
          map(
            ({ seances, joursFeries, fermetures, reservations, attentes }) =>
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
                seancesEnAttente: new Set(attentes.map((attente) => attente.seance_id)),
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
      this.decalage.set(decalagePourDate(this.choixRetour.date, maintenantABruxelles().date));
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
    return this.langue.date(date);
  }

  protected ouvrirConfirmation(seance: Seance): void {
    const connecte = this.connecte();
    if (seance.places_restantes === 0 && !connecte) return;

    this.seanceSelectionnee.set(seance);
    this.formulaireInvite.reset();
    this.nomAccompagnant.reset();
    this.accordTarifUnitaire.reset();
    this.montantReservationCentimes.set(null);
    this.confirmation.set({ etat: connecte ? 'chargement' : 'invite' });
    if (!this.dialogue().nativeElement.open) {
      this.dialogue().nativeElement.showModal();
    }

    if (!this.reservationsEnLigneAutorisees()) {
      this.confirmation.set({ etat: 'erreur', code: 'reservation_accueil' });
      return;
    }

    if (!connecte) {
      this.chargerTarifUnitaireInvite();
      return;
    }

    this.aqualine
      .obtenirCreditsReservation(seance.seance_id)
      .pipe(takeUntil(this.fermetureDialogue), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (credits) => {
          this.montantReservationCentimes.set(
            credits.abonnement_valide ? 0 : credits.tarif_unitaire_centimes,
          );
          if (seance.places_restantes === 0) {
            this.confirmation.set({ etat: 'attente', credits });
          } else if (credits.abonnement_valide) {
            this.confirmation.set({ etat: 'pret', credits });
          } else {
            this.chargerChoixAbonnement(null);
          }
        },
        error: (error: unknown) =>
          this.confirmation.set({ etat: 'erreur', code: this.codeErreur(error) }),
      });
  }

  protected rejoindreListeAttente(): void {
    const seance = this.seanceSelectionnee();
    const confirmation = this.confirmation();
    if (!seance || confirmation.etat !== 'attente') return;

    const tarif = this.accordTarifUnitaire.value ? confirmation.credits.tarif_unitaire_centimes : null;
    if (!confirmation.credits.abonnement_valide && tarif === null) return;

    this.confirmation.set({ etat: 'envoi' });
    this.aqualine
      .rejoindreListeAttente(seance.seance_id, tarif)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.confirmation.set({ etat: 'attente-confirmee' });
          this.actualisation.update((value) => value + 1);
        },
        error: (error: unknown) => {
          const code = this.codeErreur(error);
          this.confirmation.set({ etat: 'erreur', code });
          this.actualisation.update((value) => value + 1);
        },
      });
  }

  protected choisirFormule(formuleId: number): void {
    const etat = this.confirmation();
    if (
      etat.etat !== 'choix' ||
      !etat.formules.some((formule) => formule.abonnement_id === formuleId)
    ) {
      return;
    }
    this.confirmation.set({ ...etat, formuleId });
  }

  protected afficherFormulesAbonnement(): void {
    this.confirmation.set({ etat: 'chargement' });
    this.chargerChoixAbonnement(null);
  }

  protected continuerVersPaiement(): void {
    const seance = this.seanceSelectionnee();
    const etat = this.confirmation();
    const formule =
      etat.etat === 'choix'
        ? etat.formules.find((item) => item.abonnement_id === etat.formuleId)
        : undefined;
    if (!seance || !formule || !this.reservationsEnLigneAutorisees()) {
      return;
    }

    if (!this.auth.isAuthenticated()) {
      this.allerAConnexion(formule.abonnement_id, seance);
      return;
    }

    void this.router.navigateByUrl('/paiement', {
      state: {
        type: 'abonnement',
        montantCentimes: formule.prix_centimes,
        abonnementId: formule.abonnement_id,
        seanceId: seance.seance_id,
        activite: this.activite(),
      },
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

  protected confirmerReservation(): void {
    const seance = this.seanceSelectionnee();
    const etat = this.confirmation();
    if (
      !seance ||
      etat.etat !== 'pret' ||
      !this.reservationsEnLigneAutorisees() ||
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
          this.confirmation.set({ etat: 'reservation-confirmee' });
          this.actualisation.update((value) => value + 1);
        },
        error: (error: unknown) => {
          const code = this.codeErreur(error);
          this.confirmation.set({ etat: 'erreur', code });
          if (code === 'seance_complete') this.actualisation.update((value) => value + 1);
        },
      });
  }

  protected reserverSansAbonnement(): void {
    const seance = this.seanceSelectionnee();
    if (!seance || this.confirmation().etat !== 'choix' || !this.reservationsEnLigneAutorisees()) {
      return;
    }
    const montant = this.montantReservationCentimes();
    if (montant === null) return;
    if (!this.connecte()) {
      this.confirmation.set({ etat: 'invite' });
      return;
    }
    this.enregistrerReservation(this.aqualine.reserverSansAbonnement(seance.seance_id), false, montant);
  }

  protected confirmerReservationInvite(): void {
    const seance = this.seanceSelectionnee();
    if (!seance || this.confirmation().etat !== 'invite' || !this.reservationsEnLigneAutorisees()) {
      return;
    }
    const montant = this.montantReservationCentimes();
    if (montant === null) return;
    if (this.formulaireInvite.invalid) {
      this.formulaireInvite.markAllAsTouched();
      return;
    }
    const { prenom, nom, email } = this.formulaireInvite.getRawValue();
    this.enregistrerReservation(
      this.aqualine.reserverCommeInvite(seance.seance_id, {
        nom: `${prenom.trim()} ${nom.trim()}`,
        email: email.trim(),
      }),
      true,
      montant,
    );
  }

  protected ouvrirDuo(): void {
    const tarif = this.tarifDuoDisponible();
    const retour = this.confirmation();
    if (tarif === null || !this.reservationsEnLigneAutorisees()) return;
    if (retour.etat !== 'pret' && retour.etat !== 'choix' && retour.etat !== 'invite') return;

    this.confirmation.set({ etat: 'duo', retour, tarif, utiliserCredit: retour.etat === 'pret' });
    afterNextRender(() => this.titreDuo()?.nativeElement.focus(), { injector: this.injector });
  }

  protected revenirReservationSimple(): void {
    const confirmation = this.confirmation();
    if (confirmation.etat !== 'duo') return;
    const seance = this.seanceSelectionnee();
    if (seance?.places_restantes === 0) {
      this.fermerConfirmation();
      return;
    }
    if (seance && confirmation.erreur && confirmation.erreur !== 'places_duo_insuffisantes') {
      this.ouvrirConfirmation(seance);
    } else {
      this.confirmation.set(confirmation.retour);
    }
    this.dialogue().nativeElement.querySelector<HTMLElement>('.dialog-close')?.focus();
  }

  protected confirmerDuo(): void {
    const seance = this.seanceSelectionnee();
    const confirmation = this.confirmation();
    if (
      !seance ||
      confirmation.etat !== 'duo' ||
      seance.places_restantes < 2 ||
      !this.reservationsEnLigneAutorisees()
    )
      return;
    const connecte = this.connecte();
    this.nomAccompagnant.markAsTouched();
    if (!connecte) this.formulaireInvite.markAllAsTouched();
    if (this.nomAccompagnant.invalid || (!connecte && this.formulaireInvite.invalid)) return;

    const accompagnant = {
      nom: this.nomAccompagnant.value.trim(),
      tarif_unitaire_centimes: confirmation.tarif,
    };
    const utiliserCredit = connecte && confirmation.utiliserCredit;
    const { prenom, nom, email } = this.formulaireInvite.getRawValue();
    const requete: Observable<ReservationInviteCreee | void> = connecte
      ? this.aqualine.reserverDuo(seance.seance_id, utiliserCredit, accompagnant)
      : this.aqualine.reserverCommeInvite(
          seance.seance_id,
          { nom: `${prenom.trim()} ${nom.trim()}`, email: email.trim() },
          accompagnant,
        );
    this.confirmation.set({ etat: 'envoi' });
    requete.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (resultat) => {
        this.confirmation.set({
          etat: 'duo-confirme',
          montant: confirmation.tarif * (utiliserCredit ? 1 : 2),
          creditUtilise: utiliserCredit,
          email: resultat || undefined,
        });
        this.actualisation.update((value) => value + 1);
        afterNextRender(() => this.titreDuo()?.nativeElement.focus(), { injector: this.injector });
      },
      error: (error: unknown) => {
        const code = this.codeErreur(error);
        if (code === 'places_duo_insuffisantes') {
          this.seanceSelectionnee.set({ ...seance, places_restantes: 1 });
        }
        if (code === 'seance_complete') {
          this.seanceSelectionnee.set({ ...seance, places_restantes: 0 });
        }
        this.confirmation.set({ ...confirmation, erreur: code });
        this.actualisation.update((value) => value + 1);
        afterNextRender(() => this.titreDuo()?.nativeElement.focus(), { injector: this.injector });
      },
    });
  }

  private enregistrerReservation(
    requete: Observable<ReservationUnitaireCreee>,
    invite = false,
    montantCentimes = 0,
  ): void {
    this.confirmation.set({ etat: 'envoi' });
    requete.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (reservation) => {
        void this.router.navigateByUrl('/paiement', {
          state: {
            montantCentimes,
            inscriptionId: reservation.inscription_seance_id,
            jeton: reservation.jeton_annulation,
          },
        });
      },
      error: (error: unknown) => {
        const code = this.codeErreur(error);
        this.confirmation.set(invite ? { etat: 'invite', erreur: code } : { etat: 'erreur', code });
        if (code === 'seance_complete') this.actualisation.update((value) => value + 1);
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

  protected dureeFormatee(formule: FormuleAbonnement): string {
    if (formule.duree_jours === 365) return `1 ${this.textesReservation().an}`;
    if ([42, 105, 175].includes(formule.duree_jours)) {
      return `${formule.duree_jours / 7} ${this.textesReservation().semaines}`;
    }
    return `${formule.duree_jours} ${this.textesReservation().jours}`;
  }

  protected reservationsEnLigneAutorisees(): boolean {
    return !(
      maintenantABruxelles().date >= '2027-02-01' &&
      ['aquagym', 'aquapower'].includes(this.activite())
    );
  }

  protected prixFormate(formule: FormuleAbonnement): string {
    return this.formaterCentimes(formule.prix_centimes);
  }

  protected formaterCentimes(centimes: number): string {
    return this.langue.prix(centimes);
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
    return texteErreurReservation(code, this.langue.langueReservation());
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
      .pipe(takeUntil(this.fermetureDialogue), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (activites) => {
          const activite = activites.find((item) => item.code === this.activite());
          const formules = activite?.formules.filter((formule) => formule.nombre_seance > 1) ?? [];
          this.confirmation.set({
            etat: 'choix',
            formules,
            formuleId:
              formuleId !== null && formules.some((formule) => formule.abonnement_id === formuleId)
                ? formuleId
                : null,
          });
        },
        error: () =>
          this.confirmation.set({
            etat: 'choix',
            formules: [],
            formuleId: null,
            erreurCatalogue: true,
          }),
      });
  }

  private chargerTarifUnitaireInvite(): void {
    this.aqualine
      .getCatalogueAbonnements()
      .pipe(takeUntil(this.fermetureDialogue), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (activites) => {
          const formuleUnitaire = activites
            .find((item) => item.code === this.activite())
            ?.formules.find((formule) => formule.nombre_seance === 1);
          if (!formuleUnitaire) {
            this.confirmation.set({ etat: 'invite', erreur: 'tarif_unitaire_indisponible' });
            return;
          }
          this.montantReservationCentimes.set(formuleUnitaire.prix_centimes);
        },
        error: () => this.confirmation.set({ etat: 'invite', erreur: 'catalogue_indisponible' }),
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
