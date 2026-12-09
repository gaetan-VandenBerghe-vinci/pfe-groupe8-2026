import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, finalize, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import { AttenteSeance, Reservation } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';
import { obtenirTextesReservation, texteErreurReservation } from '../seances/reservation-textes';
import { LangueService } from '../../services/langue.service';

const nomsActivites = new Map([
  ['aquabike', 'Aquabike'],
  ['aquagym', 'Aquagym'],
  ['aquapower', 'Aquapower'],
]);

type EtatPageReservations =
  | { etat: 'chargement' }
  | { etat: 'erreur' }
  | { etat: 'charge'; reservations: Reservation[]; attentes: AttenteSeance[] };

@Component({
  selector: 'app-reservations',
  imports: [RouterLink],
  templateUrl: './reservations.html',
  styleUrl: './reservations.scss',
})
export class Reservations {
  protected readonly langue = inject(LangueService);
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly dialogueAnnulation =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialogueAnnulation');
  private readonly actualisation = signal(0);
  private readonly requete = computed(() =>
    this.auth.isAuthenticated() ? this.actualisation() : null,
  );
  protected readonly annulationEnCours = signal<number | null>(null);
  protected readonly reservationAAnnuler = signal<Reservation | null>(null);
  protected readonly messageAction = signal<
    { etat: 'annulee' | 'attente-quittee' } | { etat: 'erreur'; code: string } | null
  >(null);
  protected readonly retraitAttenteEnCours = signal(false);
  protected readonly textesReservation = computed(() =>
    obtenirTextesReservation(this.langue.langueReservation()),
  );

  protected readonly page = toSignal<EtatPageReservations, EtatPageReservations>(
    toObservable(this.requete).pipe(
      switchMap((requete) => {
        if (requete === null) {
          void this.router.navigateByUrl('/connexion', { replaceUrl: true });
          return of({ etat: 'chargement' } as const);
        }

        return forkJoin({
          reservations: this.aqualine.obtenirMesReservations(),
          attentes: this.aqualine.obtenirMesAttentes(),
        }).pipe(
          map(({ reservations, attentes }) => ({ etat: 'charge', reservations, attentes }) as const),
          catchError((erreur: HttpErrorResponse) => {
            if (erreur.status === 401) {
              this.auth.logout();
            }
            return of({ etat: 'erreur' } as const);
          }),
          startWith({ etat: 'chargement' } as const),
        );
      }),
    ),
    { initialValue: { etat: 'chargement' } },
  );

  constructor() {
    afterNextRender(() => this.titrePage().nativeElement.focus({ preventScroll: true }));
  }

  protected nomActivite(activite: string): string {
    return nomsActivites.get(activite) ?? activite;
  }

  protected dateFormatee(date: string): string {
    return this.langue.date(date);
  }

  protected prixFormate(centimes: number): string {
    return this.langue.prix(centimes);
  }

  protected statut(reservation: Reservation): string {
    if (reservation.reservation_annulee) return 'Inscription annulée';
    if (reservation.etat === 'annulee') return 'Séance annulée';
    if (reservation.etat === 'terminee') return 'Terminée';
    return 'Confirmée';
  }

  protected readonly texteAction = computed(() => {
    const message = this.messageAction();
    if (!message) return '';
    switch (message.etat) {
      case 'annulee':
        return this.textesReservation().annulationSucces;
      case 'attente-quittee':
        return this.textesReservation().attenteQuittee;
      case 'erreur':
        return texteErreurReservation(message.code, this.langue.langueReservation());
    }
  });

  protected demanderAnnulation(reservation: Reservation): void {
    if (
      this.reservationAAnnuler() ||
      this.annulationEnCours() !== null ||
      !reservation.annulation_possible
    )
      return;

    this.reservationAAnnuler.set(reservation);
    afterNextRender(() => this.dialogueAnnulation().nativeElement.showModal(), {
      injector: this.injector,
    });
  }

  protected fermerDialogueAnnulation(): void {
    this.dialogueAnnulation().nativeElement.close();
  }

  protected effacerSelectionAnnulation(): void {
    this.reservationAAnnuler.set(null);
  }

  protected confirmerAnnulation(): void {
    const reservation = this.reservationAAnnuler();
    if (!reservation || this.annulationEnCours() !== null) return;

    this.annulationEnCours.set(reservation.inscription_seance_id);
    this.messageAction.set(null);
    this.fermerDialogueAnnulation();
    this.titrePage().nativeElement.focus({ preventScroll: true });
    const annulation = reservation.nom_accompagnant
      ? this.aqualine.annulerInscription(reservation.inscription_seance_id)
      : this.aqualine.annulerReservation(reservation.seance_id);
    annulation
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.annulationEnCours.set(null)),
      )
      .subscribe({
        next: () => {
          this.messageAction.set({ etat: 'annulee' });
          this.actualisation.update((value) => value + 1);
        },
        error: (erreur: HttpErrorResponse) => {
          if (erreur.status === 401) {
            this.auth.logout();
            return;
          }
          this.messageAction.set({
            etat: 'erreur',
            code: this.codeErreur(erreur),
          });
          if (erreur.status === 404 || erreur.status === 409) {
            this.actualisation.update((value) => value + 1);
          }
        },
      });
  }

  protected quitterAttente(seanceId: number): void {
    if (this.retraitAttenteEnCours()) return;

    this.retraitAttenteEnCours.set(true);
    this.messageAction.set(null);
    this.aqualine
      .quitterListeAttente(seanceId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.retraitAttenteEnCours.set(false)),
      )
      .subscribe({
        next: () => {
          this.messageAction.set({ etat: 'attente-quittee' });
          this.titrePage().nativeElement.focus({ preventScroll: true });
          this.actualisation.update((value) => value + 1);
        },
        error: (erreur: HttpErrorResponse) => {
          if (erreur.status === 401) {
            this.auth.logout();
            return;
          }
          this.messageAction.set({
            etat: 'erreur',
            code: this.codeErreur(erreur),
          });
          if (erreur.status === 404) {
            this.titrePage().nativeElement.focus({ preventScroll: true });
            this.actualisation.update((value) => value + 1);
          }
        },
      });
  }

  private codeErreur(error: unknown): string {
    if (error instanceof HttpErrorResponse && typeof error.error === 'object' && error.error) {
      const code: unknown = Reflect.get(error.error, 'code');
      if (typeof code === 'string') return code;
    }
    return 'generique';
  }
}
