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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';
import { AqualineService } from '../../services/aqualine.service';
import { LangueService } from '../../services/langue.service';

@Component({
  selector: 'app-annulation-invite',
  imports: [RouterLink],
  template: `
    <main>
      <a routerLink="/">{{ langue.t('res.retour') }}</a>
      <h1 #titre tabindex="-1">{{ langue.t('invite.titre') }}</h1>
      @let resultat = consultation();
      @switch (resultat.etat) {
        @case ('chargement') {
          <p role="status">{{ langue.t('invite.recherche') }}</p>
        }
        @case ('lien-invalide') {
          <p role="alert">{{ langue.t('invite.lienInvalide') }}</p>
        }
        @case ('erreur') {
          <p role="alert">{{ langue.t('invite.erreur') }}</p>
        }
        @case ('charge') {
          <p>
            {{
              langue.t('{1} le {2} à {3}.', {
                '1': resultat.reservation.activite,
                '2': resultat.reservation.date_seance,
                '3': resultat.reservation.heure_debut,
              })
            }}
          </p>
          @let action = annulation();
          @if (resultat.reservation.participants; as participants) {
            <ul class="participants">
              @for (participant of participants; track participant.inscription_seance_id) {
                @let selectionne =
                  action?.jeton === resultat.jeton &&
                  action?.inscriptionId === participant.inscription_seance_id;
                <li>
                  <h2>{{ participant.nom }}</h2>
                  @if (
                    participant.reservation_annulee || (selectionne && action?.etat === 'annulee')
                  ) {
                    <p role="status">{{ langue.t('invite.placeAnnulee') }}</p>
                  } @else if (
                    !participant.annulation_possible ||
                    (selectionne && action?.etat === 'trop-tard')
                  ) {
                    <p role="status">{{ langue.t('invite.delaiDepasse') }}</p>
                  } @else {
                    @if (selectionne && action?.etat === 'erreur') {
                      <p role="alert">{{ langue.t('invite.erreurAnnulation') }}</p>
                    }
                    <button
                      type="button"
                      [disabled]="action?.jeton === resultat.jeton && action?.etat === 'envoi'"
                      [attr.aria-label]="
                        langue.t('invite.annulerPlaceDe', { nom: participant.nom })
                      "
                      (click)="confirmer(resultat.jeton, participant.inscription_seance_id)"
                    >
                      {{
                        selectionne && action?.etat === 'envoi'
                          ? langue.t('Annulation en cours…')
                          : langue.t('Annuler cette place')
                      }}
                    </button>
                  }
                </li>
              }
            </ul>
          } @else if (
            resultat.reservation.reservation_annulee ||
            (action?.jeton === resultat.jeton && action?.etat === 'annulee')
          ) {
            <p role="status">{{ langue.t('invite.resAnnulee') }}</p>
          } @else if (
            !resultat.reservation.annulation_possible ||
            (action?.jeton === resultat.jeton && action?.etat === 'trop-tard')
          ) {
            <p role="status">{{ langue.t('invite.delaiDepasse') }}</p>
          } @else {
            @if (action?.jeton === resultat.jeton && action?.etat === 'erreur') {
              <p role="alert">{{ langue.t('invite.erreurAnnulationRes') }}</p>
            }
            <button
              type="button"
              [disabled]="action?.jeton === resultat.jeton && action?.etat === 'envoi'"
              (click)="confirmer(resultat.jeton)"
            >
              {{
                action?.jeton === resultat.jeton && action?.etat === 'envoi'
                  ? langue.t('Annulation en cours…')
                  : langue.t('Confirmer l’annulation')
              }}
            </button>
          }
        }
      }
    </main>
  `,
  styles: `
    main {
      max-width: 48rem;
      margin-inline: auto;
      padding: clamp(1.25rem, 5vw, 3rem);
    }
    a {
      color: #0c5d6b;
    }
    .participants {
      display: grid;
      gap: 1rem;
      padding: 0;
      list-style: none;
    }
    .participants h2 {
      margin: 0 0 0.5rem;
      font-size: 1.15rem;
    }
    button {
      min-height: 44px;
      padding: 0.55rem 1rem;
      border: 0;
      border-radius: 0.5rem;
      background: #0c5d6b;
      color: white;
      font: inherit;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    :is(a, h1, button):focus-visible {
      outline: 2px solid #0c5d6b;
      outline-offset: 3px;
    }
  `,
})
export class AnnulationInvitePage {
  protected readonly langue = inject(LangueService);
  private readonly aqualine = inject(AqualineService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly titre = viewChild.required<ElementRef<HTMLHeadingElement>>('titre');
  private readonly actualisation = new Subject<void>();
  protected readonly annulation = signal<{
    jeton: string;
    inscriptionId?: number;
    etat: 'envoi' | 'annulee' | 'trop-tard' | 'erreur';
  } | null>(null);

  protected readonly consultation = toSignal(
    this.route.fragment.pipe(
      switchMap((jeton) =>
        jeton
          ? this.actualisation.pipe(
              startWith(undefined),
              switchMap(() =>
                this.aqualine.consulterAnnulationInvite(jeton).pipe(
                  map((reservation) => ({ etat: 'charge', jeton, reservation }) as const),
                  catchError((erreur: HttpErrorResponse) =>
                    of({ etat: erreur.status === 404 ? 'lien-invalide' : 'erreur' } as const),
                  ),
                ),
              ),
              startWith({ etat: 'chargement' } as const),
            )
          : of({ etat: 'lien-invalide' } as const),
      ),
    ),
    { initialValue: { etat: 'chargement' } as const },
  );

  constructor() {
    afterNextRender(() => this.titre().nativeElement.focus({ preventScroll: true }));
  }

  protected confirmer(jeton: string, inscriptionId?: number): void {
    if (this.annulation()?.jeton === jeton && this.annulation()?.etat === 'envoi') return;
    this.annulation.set({ jeton, inscriptionId, etat: 'envoi' });
    this.aqualine
      .annulerReservationInvite(jeton, inscriptionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.annulation.set({ jeton, inscriptionId, etat: 'annulee' });
          if (inscriptionId !== undefined) this.actualisation.next();
          this.titre().nativeElement.focus({ preventScroll: true });
        },
        error: (erreur: HttpErrorResponse) =>
          this.annulation.set({
            jeton,
            inscriptionId,
            etat: erreur.status === 409 ? 'trop-tard' : 'erreur',
          }),
      });
  }
}
