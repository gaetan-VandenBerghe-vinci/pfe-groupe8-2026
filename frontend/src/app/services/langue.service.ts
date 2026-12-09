import { Injectable, signal } from '@angular/core';
import { TRADUCTIONS } from '../i18n/traductions';

export type Langue = 'fr' | 'nl' | 'en';

const CLE_STOCKAGE = 'kineline.langue';

@Injectable({ providedIn: 'root' })
export class LangueService {
  readonly langue = signal<Langue>(this.chargerLangueInitiale());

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

  t(cle: string, params?: Record<string, string | number>): string {
    const courante = this.langue();
    const modele = TRADUCTIONS[courante][cle] ?? TRADUCTIONS.fr[cle] ?? cle;
    if (!params) {
      return modele;
    }
    return Object.entries(params).reduce(
      (acc, [param, valeur]) => acc.replaceAll(`{${param}}`, String(valeur)),
      modele,
    );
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
