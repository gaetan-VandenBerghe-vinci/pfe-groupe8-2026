import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, afterNextRender, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith } from 'rxjs';
import { Reservation } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';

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
  | { etat: 'compte-demo-absent' }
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

  protected readonly page = toSignal(
    this.aqualine.obtenirReservationsTemporaires().pipe(
      map((reservations) => ({ etat: 'charge', reservations }) as const),
      catchError((error: HttpErrorResponse) =>
        of({ etat: error.status === 404 ? 'compte-demo-absent' : 'erreur' } as const),
      ),
      startWith({ etat: 'chargement' } as const),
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
}
