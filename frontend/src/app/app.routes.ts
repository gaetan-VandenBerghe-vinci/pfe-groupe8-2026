import { Routes } from '@angular/router';
import { Home } from './home/home';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: Home },
  {
    path: 'connexion',
    title: 'Connexion | Kineline',
    loadComponent: () => import('./pages/auth/auth').then((module) => module.Auth),
  },
  {
    path: 'seances/:activite',
    title: 'Séances | Kineline',
    loadComponent: () => import('./pages/seances/seances').then((module) => module.Seances),
  },
  {
    path: 'reservations',
    title: 'Mes réservations | Kineline',
    loadComponent: () =>
      import('./pages/reservations/reservations').then((module) => module.Reservations),
  },
  {
    path: 'gestionnaire',
    title: 'Espace gestionnaire | Kineline',
    loadComponent: () =>
      import('./pages/gestionnaire/gestionnaire').then((module) => module.Gestionnaire),
  },
  { path: '**', redirectTo: '' },
];
