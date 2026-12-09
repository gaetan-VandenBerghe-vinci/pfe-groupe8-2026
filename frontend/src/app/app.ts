import { ViewportScroller } from '@angular/common';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from './services/auth.service';
import { LangueService } from './services/langue.service';

interface ClickBubble {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  delay: number;
}

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    '(document:click)': 'gererClicDocument($event)',
  },
})
export class App {
  protected readonly langue = inject(LangueService);
  protected readonly auth = inject(AuthService);
  protected readonly bulles = signal<ClickBubble[]>([]);
  private prochaineBulleId = 0;
  private readonly entete = viewChild<ElementRef<HTMLElement>>('entete');
  private readonly menuActivites = viewChild<ElementRef<HTMLDetailsElement>>('menuActivites');

  constructor() {
    inject(ViewportScroller).setOffset(() => [0, this.entete()?.nativeElement.offsetHeight ?? 0]);
  }

  protected deconnecter(): void {
    this.auth.logout();
  }

  protected fermerMenuActivites(): void {
    const menu = this.menuActivites()?.nativeElement;
    if (menu) menu.open = false;
  }

  protected gererClicDocument(event: MouseEvent): void {
    this.fermerMenuActivitesSiClicExterieur(event);
    this.afficherBulles(event);
  }

  protected fermerMenuActivitesSiClicExterieur(event: MouseEvent): void {
    const menu = this.menuActivites()?.nativeElement;
    if (menu?.open && !event.composedPath().includes(menu)) {
      menu.open = false;
    }
  }

  private afficherBulles(event: MouseEvent): void {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const idDepart = this.prochaineBulleId;
    const nouvellesBulles = Array.from({ length: 9 }, (_, index) => {
      const angle = (index / 9) * Math.PI * 2;
      const distance = 24 + Math.random() * 28;

      return {
        id: idDepart + index,
        x: event.clientX,
        y: event.clientY,
        dx: Math.cos(angle) * distance,
        dy: Math.sin(angle) * distance,
        size: 5 + Math.random() * 7,
        delay: Math.random() * 90,
      };
    });

    this.prochaineBulleId += nouvellesBulles.length;
    this.bulles.update((bulles) => [...bulles, ...nouvellesBulles]);

    window.setTimeout(() => {
      const ids = new Set(nouvellesBulles.map((bulle) => bulle.id));
      this.bulles.update((bulles) => bulles.filter((bulle) => !ids.has(bulle.id)));
    }, 850);
  }
}
