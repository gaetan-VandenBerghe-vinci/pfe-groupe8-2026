import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SECTIONS_FORFAITS } from './abonnements-catalogue';

@Component({
  selector: 'app-abonnements',
  imports: [RouterLink],
  templateUrl: './abonnements.html',
  styleUrl: './abonnements.scss',
})
export class Abonnements {
  protected readonly sections = SECTIONS_FORFAITS;
}
