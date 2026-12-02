import { ViewportScroller } from '@angular/common';
import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly entete = viewChild<ElementRef<HTMLElement>>('entete');

  constructor() {
    inject(ViewportScroller).setOffset(() => [0, this.entete()?.nativeElement.offsetHeight ?? 0]);
  }
}
