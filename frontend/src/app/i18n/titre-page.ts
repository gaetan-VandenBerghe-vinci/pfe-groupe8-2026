import { Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { LangueService } from '../services/langue.service';

@Injectable()
export class TitrePage extends TitleStrategy {
  private readonly langue = inject(LangueService);
  private readonly titre = inject(Title);
  private readonly source = signal('Kineline');

  constructor() {
    super();
    effect(() => this.titre.setTitle(this.langue.t(this.source())));
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.source.set(this.buildTitle(snapshot) ?? 'Kineline');
  }
}
