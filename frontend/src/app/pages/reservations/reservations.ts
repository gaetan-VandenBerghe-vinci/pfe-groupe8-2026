import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Subject, catchError, finalize, map, of, startWith, switchMap } from 'rxjs';
import { Reservation } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { AuthService } from '../../services/auth.service';

const nomsActivites = new Map([
  ['aquabike', 'Aquabike'],
  ['aquagym', 'Aquagym'],
  ['aquapower', 'Aquapower'],
]);

const formateurDateFrancais = new Intl.DateTimeFormat('fr-BE', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

type EtatPageReservations =
  { etat: 'chargement' } | { etat: 'erreur' } | { etat: 'charge'; reservations: Reservation[] };

@Component({
  selector: 'app-reservations',
  imports: [RouterLink],
  templateUrl: './reservations.html',
  styleUrl: './reservations.scss',
})
export class Reservations {
  private readonly aqualine = inject(AqualineService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly actualiser = new Subject<void>();

  protected readonly annulationEnCours = signal<number | null>(null);
  protected readonly annulationConfirmee = signal(false);
  protected readonly erreurAnnulation = signal('');

  protected readonly page = toSignal<EtatPageReservations, EtatPageReservations>(
    toObservable(this.auth.isAuthenticated).pipe(
      switchMap((connecte) => {
        if (!connecte) {
          void this.router.navigateByUrl('/connexion', { replaceUrl: true });
          return of({ etat: 'chargement' } as const);
        }

        return this.actualiser.pipe(
          startWith(undefined),
          switchMap(() =>
            this.aqualine.obtenirMesReservations().pipe(
              map((reservations) => ({ etat: 'charge', reservations }) as const),
              catchError((erreur: HttpErrorResponse) => {
                if (erreur.status === 401) {
                  this.auth.logout();
                }
                return of({ etat: 'erreur' } as const);
              }),
            ),
          ),
          startWith({ etat: 'chargement' } as const),
        );
      }),
    ),
    { initialValue: { etat: 'chargement' } },
  );

  constructor() {
    afterNextRender(() => this.titrePage().nativeElement.focus({ preventScroll: true }));
  }

  protected annulerReservation(seanceId: number): void {
    if (
      this.annulationEnCours() !== null ||
      !window.confirm('Voulez-vous annuler cette inscription ?')
    ) {
      return;
    }

    this.annulationEnCours.set(seanceId);
    this.erreurAnnulation.set('');
    this.annulationConfirmee.set(false);

    this.aqualine
      .annulerReservation(seanceId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.annulationEnCours.set(null)),
      )
      .subscribe({
        next: () => {
          this.annulationConfirmee.set(true);
          this.titrePage().nativeElement.focus({ preventScroll: true });
          this.actualiser.next();
        },
        error: (erreur: HttpErrorResponse) => {
          if (erreur.status === 401) {
            this.auth.logout();
          } else if (erreur.status === 409 || erreur.status === 404) {
            this.erreurAnnulation.set('Cette inscription ne peut plus être annulée.');
            this.actualiser.next();
          } else {
            this.erreurAnnulation.set('Impossible d’annuler cette inscription pour le moment.');
          }
        },
      });
  }

  protected nomActivite(activite: string): string {
    return nomsActivites.get(activite) ?? activite;
  }

  protected dateFormatee(date: string): string {
    return formateurDateFrancais.format(new Date(`${date}T00:00:00Z`));
  }

  protected statut(reservation: Reservation): string {
    if (reservation.reservation_annulee) return 'Inscription annulée';
    if (reservation.etat === 'annulee') return 'Séance annulée';
    if (reservation.etat === 'terminee') return 'Terminée';
    return 'Confirmée';
  }
}
