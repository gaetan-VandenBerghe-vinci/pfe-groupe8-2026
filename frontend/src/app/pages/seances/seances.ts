import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import { Seance } from '../../models/aqualine.model';
import { AqualineService } from '../../services/aqualine.service';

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
  private readonly aqualine = inject(AqualineService);
  private readonly titrePage = viewChild.required<ElementRef<HTMLHeadingElement>>('titrePage');
  private readonly parametres = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  protected readonly activite = computed(() => this.parametres().get('activite') ?? '');
  protected readonly nomActivite = computed(() => nomsActivites.get(this.activite()));
  protected readonly decalage = signal(0);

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
    return { activite: this.activite(), du, au };
  });

  protected readonly planning = toSignal(
    toObservable(this.requete).pipe(
      switchMap((requete) => {
        if (!requete) return of({ etat: 'chargement' } as const);

        const { activite, du, au } = requete;
        return forkJoin({
          seances: this.aqualine.getSeances(activite, du, au),
          joursFeries: this.aqualine.getJoursFeries(du, au),
        }).pipe(
          map(
            ({ seances, joursFeries }) =>
              ({
                etat: 'charge',
                jours: grouperSeances(seances),
                joursFeries: new Map(joursFeries.map(({ date, nom }) => [date, nom])),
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
}
