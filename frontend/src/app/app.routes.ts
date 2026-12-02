import { Routes } from '@angular/router';
import { Home } from './home/home';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: Home },
  {
    path: 'seances/:activite',
    title: 'Séances | Kineline',
    loadComponent: () => import('./pages/seances/seances').then((module) => module.Seances),
  },
  { path: '**', redirectTo: '' },
];
