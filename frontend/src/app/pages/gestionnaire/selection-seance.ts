import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { SeanceGestionnaire } from '../../services/gestionnaire.service';
import {
  construireSemaine,
  dateLocaleVersIso,
  decalagePourDate,
  localiserSemaine,
  maintenantABruxelles,
} from '../calendrier-semaines';
import { LangueService } from '../../services/langue.service';

function dateIsoSeance(date: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return dateLocaleVersIso(iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : date);
}

@Component({
  selector: 'app-selection-seance',
  templateUrl: './selection-seance.html',
  styleUrl: './selection-seance.scss',
})
export class SelectionSeance {
  protected readonly langue = inject(LangueService);
  readonly seances = input.required<readonly SeanceGestionnaire[]>();
  readonly selection = input.required<SeanceGestionnaire | null>();
  readonly indisponible = input(false);
  readonly seanceChoisie = output<number>();

  private readonly dialogue = viewChild.required<ElementRef<HTMLDialogElement>>('dialogue');
  private readonly declencheur = viewChild.required<ElementRef<HTMLButtonElement>>('declencheur');
  private readonly aujourdhui = signal(maintenantABruxelles().date);
  protected readonly decalage = signal(0);
  protected readonly activite = signal('');

  protected readonly activites = computed(() =>
    [...new Set(this.seances().map((seance) => seance.activite))].sort((a, b) =>
      a.localeCompare(b, this.langue.localeDate()),
    ),
  );
  private readonly seancesParDate = computed(() => {
    const parDate = new Map<string, SeanceGestionnaire[]>();
    for (const seance of this.seances()) {
      const date = dateIsoSeance(seance.date);
      if (!date) continue;

      const seancesDuJour = parDate.get(date) ?? [];
      seancesDuJour.push(seance);
      parDate.set(date, seancesDuJour);
    }
    return parDate;
  });
  protected readonly semaine = computed(() =>
    localiserSemaine(
      construireSemaine(this.aujourdhui(), this.decalage()),
      this.langue.localeDate(),
    ),
  );
  protected readonly peutAvancer = computed(() =>
    [...this.seancesParDate().keys()].some((date) => date > this.semaine().au),
  );
  protected readonly jours = computed(() => {
    const activite = this.activite();
    return this.semaine().jours.map((jour) => ({
      ...jour,
      seances: (this.seancesParDate().get(jour.date) ?? []).filter(
        (seance) => !activite || seance.activite === activite,
      ),
    }));
  });
  protected readonly semaineVide = computed(() =>
    this.jours().every((jour) => !jour.seances.length),
  );

  protected ouvrirCalendrier(): void {
    const aujourdhui = maintenantABruxelles().date;
    const selection = this.selection();
    const dateSelection = selection ? dateIsoSeance(selection.date) : null;
    this.aujourdhui.set(aujourdhui);
    this.decalage.set(dateSelection ? decalagePourDate(dateSelection, aujourdhui) : 0);
    if (!this.activites().includes(this.activite())) this.activite.set('');
    this.dialogue().nativeElement.showModal();
  }

  protected changerSemaine(delta: -1 | 1): void {
    if ((delta === -1 && this.decalage() === 0) || (delta === 1 && !this.peutAvancer())) return;
    this.decalage.update((valeur) => valeur + delta);
  }

  protected choisirSeance(seance: SeanceGestionnaire): void {
    this.seanceChoisie.emit(seance.seance_id);
    this.fermerCalendrier();
  }

  protected fermerCalendrier(): void {
    this.dialogue().nativeElement.close();
  }

  protected fermerSurFond(event: MouseEvent): void {
    if (event.target === this.dialogue().nativeElement) this.fermerCalendrier();
  }

  protected rendreFocus(): void {
    this.declencheur().nativeElement.focus();
  }

  protected formaterDate(date: string): string {
    const iso = dateIsoSeance(date);
    return iso ? this.langue.date(iso, 'full') : date;
  }
}
