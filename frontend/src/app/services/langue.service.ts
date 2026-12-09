import { Injectable, computed, signal } from '@angular/core';
import { interfaceNl } from '../i18n/interface.nl';
import { TRADUCTIONS } from '../i18n/traductions';

export type Langue = 'fr' | 'nl' | 'en';

const CLE_STOCKAGE = 'kineline.langue';
const CLES_PAR_TEXTE = new Map(Object.entries(TRADUCTIONS.fr).map(([cle, texte]) => [texte, cle]));

type Parametres = Record<string, string | number | null | undefined>;

export interface MessageTraduisible {
  texte: string;
  parametres?: Parametres;
}

@Injectable({ providedIn: 'root' })
export class LangueService {
  readonly langue = signal<Langue>(this.chargerLangueInitiale());
  private readonly dates = computed(() => ({
    long: new Intl.DateTimeFormat(this.localeDate(), { dateStyle: 'long', timeZone: 'UTC' }),
    full: new Intl.DateTimeFormat(this.localeDate(), { dateStyle: 'full', timeZone: 'UTC' }),
  }));
  private readonly euros = computed(
    () => new Intl.NumberFormat(this.localeDate(), { style: 'currency', currency: 'EUR' }),
  );

  constructor() {
    this.appliquerLangueDocument(this.langue());
  }

  definirLangue(nouvelleLangue: Langue): void {
    this.langue.set(nouvelleLangue);
    this.appliquerLangueDocument(nouvelleLangue);
    try {
      localStorage.setItem(CLE_STOCKAGE, nouvelleLangue);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }

  t(source: string | null, params?: Parametres): string {
    if (source === null) return '';

    const courante = this.langue();
    const cle = Object.hasOwn(TRADUCTIONS.fr, source) ? source : CLES_PAR_TEXTE.get(source);
    const modele =
      (courante === 'nl' && Object.hasOwn(interfaceNl, source) ? interfaceNl[source] : undefined) ??
      (cle ? (TRADUCTIONS[courante][cle] ?? TRADUCTIONS.fr[cle]) : source);
    if (!params) {
      return modele;
    }
    return modele.replace(/\{(\w+)\}/g, (original, nom: string) =>
      Object.hasOwn(params, nom) ? String(params[nom] ?? '') : original,
    );
  }

  message({ texte, parametres }: MessageTraduisible): string {
    return this.t(texte, parametres);
  }

  localeDate(): string {
    switch (this.langue()) {
      case 'nl':
        return 'nl-BE';
      case 'en':
        return 'en-GB';
      default:
        return 'fr-BE';
    }
  }

  langueReservation(): 'fr' | 'nl' {
    return this.langue() === 'nl' ? 'nl' : 'fr';
  }

  date(dateIso: string, dateStyle: 'long' | 'full' = 'long'): string {
    return this.dates()[dateStyle].format(new Date(`${dateIso}T00:00:00Z`));
  }

  prix(centimes: number): string {
    return this.euros().format(centimes / 100);
  }

  jourFerie(nom: string): string {
    return nom
      .split(' / ')
      .map((partie) => this.t(partie))
      .join(' / ');
  }

  motifAnnulation(motif: string): string {
    const prefixe = 'Jour férié · ';
    return motif.startsWith(prefixe)
      ? this.t('Jour férié · {1}', { 1: this.jourFerie(motif.slice(prefixe.length)) })
      : motif;
  }

  private chargerLangueInitiale(): Langue {
    try {
      const sauvegardee = localStorage.getItem(CLE_STOCKAGE);
      if (sauvegardee === 'fr' || sauvegardee === 'nl' || sauvegardee === 'en') {
        return sauvegardee;
      }
    } catch {
      // Ignore storage failures.
    }
    return 'fr';
  }

  private appliquerLangueDocument(langue: Langue): void {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = langue;
    }
  }
}
