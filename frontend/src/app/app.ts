import { ViewportScroller } from '@angular/common';
import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from './services/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly entete = viewChild<ElementRef<HTMLElement>>('entete');

  constructor() {
    inject(ViewportScroller).setOffset(() => [0, this.entete()?.nativeElement.offsetHeight ?? 0]);
  }

  protected deconnecter(): void {
    this.auth.logout();
  }
}
