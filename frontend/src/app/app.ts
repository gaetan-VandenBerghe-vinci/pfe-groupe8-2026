import { ViewportScroller } from '@angular/common';
import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from './services/auth.service';
import { LangueService } from './services/langue.service';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    '(document:click)': 'fermerMenuActivitesSiClicExterieur($event)',
  },
})
export class App {
  protected readonly langue = inject(LangueService);
  protected readonly auth = inject(AuthService);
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

  protected fermerMenuActivitesSiClicExterieur(event: MouseEvent): void {
    const menu = this.menuActivites()?.nativeElement;
    if (menu?.open && !event.composedPath().includes(menu)) {
      menu.open = false;
    }
  }
}
