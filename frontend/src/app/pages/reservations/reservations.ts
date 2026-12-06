import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { Reservation } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';
import { obtenirTextesReservation, texteErreurReservation } from '../seances/reservation-textes';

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
  | { etat: 'chargement' }
  | { etat: 'non-connecte' }
  | { etat: 'erreur' }
  | { etat: 'charge'; reservations: Reservation[] };

@Component({
  selector: 'app-reservations',
  imports: [RouterLink],
  templateUrl: './reservations.html',
  styleUrl: './reservations.scss',
})
export class Reservations {
  private readonly aqualine = inject(AqualineService);
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly actualisation = signal(0);
  protected readonly annulationEnCours = signal<number | null>(null);
  protected readonly messageAnnulation = signal<{ texte: string; erreur: boolean } | null>(null);
  protected readonly textes = obtenirTextesReservation();

  protected readonly page = toSignal(
    toObservable(this.actualisation).pipe(
      switchMap(() =>
        this.aqualine.obtenirMesReservations().pipe(
          map((reservations) => ({ etat: 'charge', reservations }) as const),
          catchError((error: HttpErrorResponse) =>
            of({ etat: error.status === 401 ? 'non-connecte' : 'erreur' } as const),
          ),
          startWith({ etat: 'chargement' } as const),
        ),
      ),
    ),
    { initialValue: { etat: 'chargement' } as const },
  );

  constructor() {
    afterNextRender(() => this.titrePage().nativeElement.focus({ preventScroll: true }));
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

  protected annulerReservation(reservation: Reservation): void {
    if (this.annulationEnCours() !== null || !reservation.annulation_possible) return;

    this.annulationEnCours.set(reservation.seance_id);
    this.messageAnnulation.set(null);
    this.aqualine.annulerReservation(reservation.seance_id).subscribe({
      next: () => {
        this.annulationEnCours.set(null);
        this.messageAnnulation.set({ texte: this.textes.annulationSucces, erreur: false });
        this.actualisation.update((value) => value + 1);
      },
      error: (error: unknown) => {
        this.annulationEnCours.set(null);
        this.messageAnnulation.set({
          texte: texteErreurReservation(this.codeErreur(error)),
          erreur: true,
        });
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
