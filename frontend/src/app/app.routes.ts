import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Home } from './home/home';
import { AuthService } from './services/auth.service';

const chargerGestionnaire = () =>
  import('./pages/gestionnaire/gestionnaire').then((module) => module.Gestionnaire);

const accesGestionnaire: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/connexion'], {
      queryParams: { returnUrl: state.url },
    });
  }

  return auth.user()?.role === 'gestionnaire' ? true : router.createUrlTree(['/']);
};

const accesEtudiant: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/connexion'], {
      queryParams: { returnUrl: state.url },
    });
  }

  return auth.user()?.role === 'etudiant' ? true : router.createUrlTree(['/']);
};

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: Home },
  {
    path: 'connexion',
    title: 'Connexion | Kineline',
    loadComponent: () => import('./pages/auth/auth').then((module) => module.Auth),
  },
  {
    path: 'abonnements',
    title: 'Abonnements | Kineline',
    loadComponent: () =>
      import('./pages/abonnements/abonnements').then((module) => module.Abonnements),
  },
  {
    path: 'abonnements/acheter/:activite',
    title: 'Acheter un abonnement | Kineline',
    loadComponent: () =>
      import('./pages/abonnements/acheter-abonnement').then((module) => module.AcheterAbonnement),
  },
  {
    path: 'seances/:activite',
    title: 'Séances | Kineline',
    loadComponent: () => import('./pages/seances/seances').then((module) => module.Seances),
  },
  {
    path: 'annulation-reservation',
    title: 'Annuler une réservation | Kineline',
    loadComponent: () =>
      import('./pages/annulation-invite/annulation-invite').then(
        (module) => module.AnnulationInvitePage,
      ),
  },
  {
    path: 'reservations',
    title: 'Mes réservations | Kineline',
    canActivate: [
      () => inject(AuthService).isAuthenticated() || inject(Router).createUrlTree(['/connexion']),
    ],
    loadComponent: () =>
      import('./pages/reservations/reservations').then((module) => module.Reservations),
  },
  {
    path: 'etudiant',
    title: 'Espace étudiant | Kineline',
    canActivate: [accesEtudiant],
    loadComponent: () => import('./pages/etudiant/etudiant').then((module) => module.Etudiant),
  },
  {
    path: 'gestionnaire',
    title: 'Espace gestionnaire | Kineline',
    canActivate: [accesGestionnaire],
    canActivateChild: [accesGestionnaire],
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Vue d’ensemble | Gestionnaire',
        loadComponent: chargerGestionnaire,
      },
      {
        path: 'seances',
        title: 'Séances | Gestionnaire',
        loadComponent: chargerGestionnaire,
      },
      {
        path: 'clients',
        title: 'Clients | Gestionnaire',
        loadComponent: chargerGestionnaire,
      },
      {
        path: 'abonnements',
        title: 'Abonnements | Gestionnaire',
        loadComponent: chargerGestionnaire,
      },
      {
        path: 'statistiques',
        title: 'Statistiques | Gestionnaire',
        loadComponent: chargerGestionnaire,
      },
      {
        path: 'fermetures',
        title: 'Fermetures | Gestionnaire',
        loadComponent: chargerGestionnaire,
      },
    ],
  },
  {
    path: 'paiement',
    title: 'Paiement | Kineline',
    loadComponent: () => import('./pages/paiement/paiement').then((module) => module.Paiement),
  },
  {
    path: 'paiement/retour',
    title: 'Paiement | Kineline',
    loadComponent: () =>
      import('./pages/paiement/paiement-retour').then((module) => module.PaiementRetour),
  },
  { path: '**', redirectTo: '' },
];
