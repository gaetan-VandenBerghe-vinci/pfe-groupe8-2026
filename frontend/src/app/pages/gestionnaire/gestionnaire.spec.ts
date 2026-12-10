import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { authInterceptor } from '../../services/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { Gestionnaire } from './gestionnaire';

describe('Gestionnaire', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Gestionnaire],
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-gestionnaire-de-test',
      token_type: 'Bearer',
      expires_in: 3600,
      user: {
        id: 8,
        name: 'Équipe Gestionnaire',
        email: 'gestionnaire@kineline.test',
        role: 'gestionnaire',
      },
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    vi.useRealTimers();
  });

  it('redirige vers la connexion quand aucun compte n’est connecté', async () => {
    TestBed.inject(AuthService).logout();
    const harness = await RouterTestingHarness.create('/gestionnaire/seances');

    expect(TestBed.inject(Router).url).toContain('/connexion');
    expect(harness.routeNativeElement?.querySelector('h2')?.textContent).toContain(
      'Ravi de vous revoir',
    );
    TestBed.inject(HttpTestingController).expectNone('http://localhost:3000/gestionnaire/auth/me');
  });

  it('refuse la route gestionnaire à un client connecté', async () => {
    const auth = TestBed.inject(AuthService);
    auth.storeSession({
      access_token: 'jeton-client-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: {
        id: 8,
        name: 'Client de test',
        email: 'client@kineline.test',
        role: 'client',
      },
    });
    const harness = await RouterTestingHarness.create('/gestionnaire/seances');

    expect(TestBed.inject(Router).url).toBe('/');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain(
      'Trois façons de bouger',
    );
    TestBed.inject(HttpTestingController).expectNone('http://localhost:3000/gestionnaire/auth/me');
  });

  it('signale quand la route des périodes n’est pas encore disponible dans le backend', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/fermetures');
    const http = TestBed.inject(HttpTestingController);
    await harness.fixture.whenStable();

    const profil = http.expectOne('http://localhost:3000/gestionnaire/auth/me');
    expect(profil.request.headers.get('Authorization')).toBe('Bearer jeton-gestionnaire-de-test');
    profil.flush(profilGestionnaire);

    http
      .expectOne('http://localhost:3000/gestionnaire/fermetures')
      .flush({}, { status: 404, statusText: 'Introuvable' });
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    await harness.fixture.whenStable();

    expect(harness.routeNativeElement?.textContent).toContain(
      'Redémarrez le backend puis actualisez la page.',
    );
  });

  it('filtre le calendrier par activité et charge les inscrits de la séance choisie', async () => {
    // Il est lundi à Bruxelles alors que l’horloge UTC est encore au dimanche.
    vi.setSystemTime(new Date('2026-12-06T23:30:00Z'));
    const harness = await RouterTestingHarness.create('/gestionnaire/seances');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000/gestionnaire';
    const seance = {
      seance_id: 74,
      activite: 'Aquabike',
      date: '09/12/2026',
      heure_debut: '19:30',
      heure_fin: '20:15',
      places_max: 16,
      places_restantes: 16,
    };

    await fixture.whenStable();
    http.expectOne(`${api}/auth/me`).flush(profilGestionnaire);
    http.expectOne(`${api}/clients`).flush([]);
    http.expectOne(`${api}/fermetures`).flush([]);
    http.expectOne(`${api}/seances/annulees`).flush([]);
    http
      .expectOne(`${api}/seances`)
      .flush([
        seance,
        { ...seance, seance_id: 26, activite: 'Aquagym', date: '2026-12-16' },
        { ...seance, seance_id: 73, date: '16/12/2026', places_restantes: 0 },
      ]);
    http.expectOne(`${api}/seances/74/inscriptions`).flush([]);
    http.expectOne(`${api}/seances/74/inscriptions/annulees`).flush([]);
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    const declencheur = page.querySelector<HTMLButtonElement>(
      'app-selection-seance [aria-haspopup="dialog"]',
    )!;
    const calendrier = page.querySelector<HTMLDialogElement>('.calendrier-seances')!;
    calendrier.showModal = () => calendrier.setAttribute('open', '');
    calendrier.close = () => {
      calendrier.removeAttribute('open');
      calendrier.dispatchEvent(new Event('close'));
    };
    declencheur.click();
    await fixture.whenStable();

    const precedente = calendrier.querySelector<HTMLButtonElement>(
      '[aria-label="Semaine précédente"]',
    )!;
    const suivante = calendrier.querySelector<HTMLButtonElement>(
      '[aria-label="Semaine suivante"]',
    )!;
    expect(precedente.disabled).toBe(true);
    expect(calendrier.querySelector('time[aria-current="date"]')?.getAttribute('datetime')).toBe(
      '2026-12-07',
    );
    suivante.click();
    await fixture.whenStable();
    expect(calendrier.querySelectorAll('.calendrier-creneau')).toHaveLength(2);

    const filtre = calendrier.querySelector('select')!;
    filtre.value = 'Aquabike';
    filtre.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(calendrier.querySelectorAll('.calendrier-creneau')).toHaveLength(1);
    const creneau = calendrier.querySelector<HTMLButtonElement>('.calendrier-creneau')!;
    expect(creneau.textContent).toContain('Complet');
    creneau.click();

    http.expectOne(`${api}/seances/73/inscriptions`).flush([]);
    http.expectOne(`${api}/seances/73/inscriptions/annulees`).flush([]);
    await fixture.whenStable();
    expect(calendrier.open).toBe(false);
    expect(document.activeElement).toBe(declencheur);
    expect(page.querySelector('.seance-courante')?.textContent).toContain('16 décembre 2026');

    declencheur.click();
    await fixture.whenStable();
    expect(calendrier.querySelector('.calendrier-creneau[aria-current="true"]')).not.toBeNull();
  });

  it('ouvre la page des séances et permet de gérer les inscriptions après connexion', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/seances');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);

    const seances = http.expectOne('http://localhost:3000/gestionnaire/seances');
    const clients = http.expectOne('http://localhost:3000/gestionnaire/clients');
    const fermetures = http.expectOne('http://localhost:3000/gestionnaire/fermetures');
    const historique = http.expectOne('http://localhost:3000/gestionnaire/seances/annulees');
    expect(seances.request.withCredentials).toBe(true);
    expect(clients.request.withCredentials).toBe(true);
    expect(fermetures.request.withCredentials).toBe(true);
    expect(historique.request.withCredentials).toBe(true);
    fermetures.flush([]);
    historique.flush([]);
    seances.flush([
      {
        seance_id: 42,
        activite: 'Aquagym',
        date: '2026-07-14',
        heure_debut: '10:00',
        heure_fin: '11:00',
        places_max: 10,
        places_restantes: 3,
      },
    ]);
    clients.flush([
      { client_id: 7, nom: 'Client de test', email: 'client@test.be' },
      { client_id: 8, nom: 'Demo participant', email: 'participant@test.be' },
      { client_id: 9, nom: 'Autre client', email: 'demo@autre.test' },
    ]);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions/annulees').flush([]);
    await fixture.whenStable();

    let page = harness.routeNativeElement!;
    expect(TestBed.inject(Router).url).toBe('/gestionnaire/seances');
    expect(page.querySelector('h1')?.textContent).toContain('Les prochaines séances');
    expect(page.querySelector('.quick-card')).toBeNull();
    expect(page.textContent).not.toContain('Actions rapides');
    expect(page.querySelector('.seance-courante')?.textContent).toContain('14 juillet 2026');
    expect(page.textContent).toContain('3 place(s) restante(s)');
    expect(page.querySelectorAll('button:disabled').length).toBeGreaterThan(0);

    const lienSeances = page.querySelector<HTMLAnchorElement>(
      '.side-nav a[routerLink="/gestionnaire/seances"]',
    )!;
    expect(lienSeances.classList.contains('active')).toBe(true);
    expect(lienSeances.getAttribute('aria-current')).toBe('location');
    expect(
      page.querySelector('.side-nav a[routerLink="/gestionnaire/abonnements"]'),
    ).not.toBeNull();

    const rechercheClient = page.querySelector<HTMLInputElement>('#client-a-ajouter')!;
    expect(page.querySelector<HTMLInputElement>('#mode-inscription-credit')!.checked).toBe(true);
    rechercheClient.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    expect(page.querySelectorAll('.client-suggestion').length).toBe(3);

    rechercheClient.value = 'demo';
    rechercheClient.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelectorAll('.client-suggestion').length).toBe(2);
    expect(page.textContent).toContain('Demo participant');
    expect(page.textContent).toContain('demo@autre.test');

    rechercheClient.value = 'client@test.be';
    rechercheClient.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelectorAll('.client-suggestion').length).toBe(1);
    page.querySelector<HTMLButtonElement>('.client-suggestion')!.click();
    await fixture.whenStable();
    expect(page.querySelector<HTMLButtonElement>('.add-client-form button')!.disabled).toBe(false);
    page
      .querySelector('.add-client-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    const ajout = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/gestionnaire/seances/42/inscriptions',
    });
    expect(ajout.request.body).toEqual({ client_id: 7, utiliser_credit: true });
    expect(ajout.request.withCredentials).toBe(true);
    ajout.flush({ inscription_seance_id: 105, seances_restantes: 4 });
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([
      {
        inscription_seance_id: 105,
        client_id: 7,
        nom: 'Client de test',
        email: 'client@test.be',
        abonnement_utilise: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions/annulees').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([
      {
        seance_id: 42,
        activite: 'Aquagym',
        date: '14/07/2026',
        heure_debut: '10:00',
        heure_fin: '11:00',
        places_max: 10,
        places_restantes: 2,
      },
    ]);
    await fixture.whenStable();
    expect(page.textContent).toContain('Client ajouté. Il reste 4 crédit(s) à son abonnement.');

    page.querySelector<HTMLButtonElement>('.withdraw-button')!.click();
    await fixture.whenStable();
    page.querySelector<HTMLButtonElement>('.button-danger')!.click();
    await fixture.whenStable();
    const retrait = http.expectOne({
      method: 'DELETE',
      url: 'http://localhost:3000/gestionnaire/inscriptions/105',
    });
    expect(retrait.request.withCredentials).toBe(true);
    retrait.flush({ seances_restantes: 5 });
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions/annulees').flush([
      {
        client_id: 7,
        nom: 'Client de test',
        email: 'client@test.be',
        date_retrait: '14/07/2026 09:30',
        abonnement_utilise: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([
      {
        seance_id: 42,
        activite: 'Aquagym',
        date: '14/07/2026',
        heure_debut: '10:00',
        heure_fin: '11:00',
        places_max: 10,
        places_restantes: 3,
      },
    ]);
    await fixture.whenStable();
    expect(page.textContent).toContain('Client retiré. Un crédit a été restitué (solde : 5).');
    expect(page.textContent).toContain('Historique des clients retirés (1)');
    expect(page.textContent).toContain('Retiré le 14/07/2026 09:30');

    page.querySelector<HTMLInputElement>('#mode-inscription-gratuite')!.click();
    page.querySelector<HTMLButtonElement>('.readd-button')!.click();
    await fixture.whenStable();
    const reinscription = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/gestionnaire/seances/42/inscriptions',
    });
    expect(reinscription.request.body).toEqual({ client_id: 7, utiliser_credit: false });
    reinscription.flush({ inscription_seance_id: 106, seances_restantes: null });
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([
      {
        inscription_seance_id: 106,
        client_id: 7,
        nom: 'Client de test',
        email: 'client@test.be',
        abonnement_utilise: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions/annulees').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([
      {
        seance_id: 42,
        activite: 'Aquagym',
        date: '14/07/2026',
        heure_debut: '10:00',
        heure_fin: '11:00',
        places_max: 10,
        places_restantes: 2,
      },
    ]);
    await fixture.whenStable();
    expect(page.textContent).toContain('Client réinscrit gratuitement (aucun crédit déduit).');
    expect(page.textContent).toContain('Clients inscrits (1)');
    expect(page.textContent).toContain('Historique des clients retirés (0)');

    page
      .querySelector<HTMLAnchorElement>('.side-nav a[routerLink="/gestionnaire/fermetures"]')!
      .click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/gestionnaire/fermetures');
    page = harness.routeNativeElement!;

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    await fixture.whenStable();
    expect(page.querySelector('h1')?.textContent).toContain('Périodes de congé et de fermeture');

    const dateDebut = page.querySelector<HTMLInputElement>('#fermeture-date-debut')!;
    const dateFin = page.querySelector<HTMLInputElement>('#fermeture-date-fin')!;
    const motif = page.querySelector<HTMLInputElement>('#fermeture-motif')!;
    expect(dateDebut.type).toBe('text');
    expect(dateDebut.placeholder).toBe('JJ/MM/AAAA');
    dateDebut.value = '31/02/2026';
    dateDebut.dispatchEvent(new Event('input', { bubbles: true }));
    dateFin.value = '14/07/2026';
    dateFin.dispatchEvent(new Event('input', { bubbles: true }));
    motif.value = 'Congés annuels';
    motif.dispatchEvent(new Event('input', { bubbles: true }));
    page
      .querySelector<HTMLFormElement>('.closure-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(page.textContent).toContain('Saisissez les dates au format JJ/MM/AAAA.');

    const calendrierDebut = page.querySelector<HTMLInputElement>('.native-date-picker')!;
    expect(calendrierDebut.type).toBe('date');
    calendrierDebut.value = '2026-07-14';
    calendrierDebut.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    expect(dateDebut.value).toBe('14/07/2026');

    page
      .querySelector<HTMLFormElement>('.closure-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    const creationFermeture = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/gestionnaire/fermetures',
    });
    expect(creationFermeture.request.body).toEqual({
      date_debut: '2026-07-14',
      date_fin: '2026-07-14',
      motif: 'Congés annuels',
    });
    creationFermeture.flush({
      seances_annulees: 1,
      inscriptions_annulees: 1,
      credits_restitues: 1,
    });
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([
      {
        periode_fermeture_id: 3,
        date_debut: '2026-07-14',
        date_fin: '2026-07-14',
        motif: 'Congés annuels',
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http
      .expectOne('http://localhost:3000/gestionnaire/clients')
      .flush([{ client_id: 7, nom: 'Client de test', email: 'client@test.be' }]);
    await fixture.whenStable();
    expect(page.textContent).toContain('1 séance(s) annulée(s)');
    expect(page.textContent).toContain('14/07/2026');

    Array.from(page.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Modifier')!
      .click();
    expect(dateDebut.value).toBe('14/07/2026');
    motif.value = 'Vacances annuelles';
    motif.dispatchEvent(new Event('input', { bubbles: true }));
    page
      .querySelector<HTMLFormElement>('.closure-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    const modificationFermeture = http.expectOne({
      method: 'PUT',
      url: 'http://localhost:3000/gestionnaire/fermetures/3',
    });
    expect(modificationFermeture.request.body.motif).toBe('Vacances annuelles');
    modificationFermeture.flush({
      seances_annulees: 0,
      inscriptions_annulees: 0,
      credits_restitues: 0,
    });
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([
      {
        periode_fermeture_id: 3,
        date_debut: '2026-07-14',
        date_fin: '2026-07-14',
        motif: 'Vacances annuelles',
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http
      .expectOne('http://localhost:3000/gestionnaire/clients')
      .flush([{ client_id: 7, nom: 'Client de test', email: 'client@test.be' }]);
    await fixture.whenStable();

    Array.from(page.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Supprimer')!
      .click();
    await fixture.whenStable();
    page.querySelector<HTMLButtonElement>('.closure-list .button-danger')!.click();
    await fixture.whenStable();
    const suppressionFermeture = http.expectOne({
      method: 'DELETE',
      url: 'http://localhost:3000/gestionnaire/fermetures/3',
    });
    suppressionFermeture.flush(null);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http
      .expectOne('http://localhost:3000/gestionnaire/clients')
      .flush([{ client_id: 7, nom: 'Client de test', email: 'client@test.be' }]);
    await fixture.whenStable();
    expect(page.textContent).toContain('Période supprimée.');
  });

  it('consulte et filtre les abonnements des clients', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/abonnements');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([
      { client_id: 7, nom: 'Camille Dupont', email: 'camille@test.be' },
      { client_id: 8, nom: 'Max Martin', email: 'max@test.be' },
      { client_id: 9, nom: 'Camille Legrand', email: 'legrand@test.be' },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    const requeteAbonnements = http.expectOne('http://localhost:3000/gestionnaire/abonnements');
    expect(requeteAbonnements.request.withCredentials).toBe(true);
    requeteAbonnements.flush([
      {
        source: 'catalogue',
        abonnement_id: 1,
        client_id: 7,
        nom: 'Camille Dupont',
        email: 'camille@test.be',
        activite: 'Aquagym',
        seances_total: 10,
        seances_restantes: 6,
        date_debut: '2026-12-01',
        date_fin: '2026-12-12',
        statut: 'actif',
        jours_restants: 5,
      },
      {
        source: 'catalogue',
        abonnement_id: 2,
        client_id: 8,
        nom: 'Max Martin',
        email: 'max@test.be',
        activite: 'Aquabike',
        seances_total: 10,
        seances_restantes: 3,
        date_debut: '2026-11-01',
        date_fin: '2027-01-01',
        statut: 'actif',
        jours_restants: 25,
      },
      {
        source: 'legacy',
        abonnement_id: 3,
        client_id: 9,
        nom: 'Camille Legrand',
        email: 'legrand@test.be',
        activite: 'Aquabike',
        seances_total: 20,
        seances_restantes: 0,
        date_debut: '2026-01-01',
        date_fin: '2026-10-01',
        statut: 'expire',
        jours_restants: -67,
      },
    ]);
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    expect(page.querySelector('#titre-abonnements')?.textContent).toContain(
      'Abonnements des clients',
    );
    expect(page.querySelector('.subscription-summary')?.textContent).toContain('Abonnements prévus');
    expect(page.querySelector('.subscription-summary')?.textContent).not.toContain(
      'Crédits disponibles',
    );
    expect(page.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(
      page
        .querySelector('.side-nav a[routerLink="/gestionnaire/abonnements"]')
        ?.getAttribute('aria-current'),
    ).toBe('location');

    const recherche = page.querySelector<HTMLInputElement>('#recherche-abonnements')!;
    recherche.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    expect(page.querySelectorAll('.subscription-client-suggestion')).toHaveLength(3);

    recherche.value = 'camille';
    recherche.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelectorAll('.subscription-client-suggestion')).toHaveLength(2);
    expect(page.textContent).toContain('camille@test.be');
    expect(page.textContent).toContain('legrand@test.be');

    recherche.value = 'camille@test.be';
    recherche.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelectorAll('.subscription-client-suggestion')).toHaveLength(1);
    page.querySelector<HTMLButtonElement>('.subscription-client-suggestion')!.click();
    await fixture.whenStable();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.textContent).toContain('Camille Dupont');

    recherche.value = '';
    recherche.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    const statut = page.querySelector<HTMLSelectElement>('#filtre-statut-abonnements')!;
    statut.value = 'expire';
    statut.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.textContent).toContain('Expiré');

    const activite = page.querySelector<HTMLSelectElement>('#filtre-activite-abonnements')!;
    activite.value = 'Aquabike';
    activite.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.textContent).toContain('Camille Legrand');

    statut.value = 'tous';
    statut.dispatchEvent(new Event('change', { bubbles: true }));
    activite.value = 'toutes';
    activite.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();

    const ligneCamille = Array.from(page.querySelectorAll('tbody tr')).find((ligne) =>
      ligne.textContent?.includes('Camille Dupont'),
    )!;
    ligneCamille.querySelector<HTMLButtonElement>('.subscription-actions button')!.click();
    await fixture.whenStable();

    const formulaireProlongation = page.querySelector<HTMLFormElement>(
      '.subscription-extension-form',
    )!;
    const quantite =
      formulaireProlongation.querySelector<HTMLInputElement>('input[type="number"]')!;
    const unite = formulaireProlongation.querySelector<HTMLSelectElement>('select')!;
    quantite.value = '2';
    quantite.dispatchEvent(new Event('input', { bubbles: true }));
    unite.value = 'mois';
    unite.dispatchEvent(new Event('change', { bubbles: true }));
    formulaireProlongation.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    const prolongation = http.expectOne({
      method: 'PUT',
      url: 'http://localhost:3000/gestionnaire/abonnements/catalogue/1/prolonger',
    });
    expect(prolongation.request.body).toEqual({ quantite: 2, unite: 'mois' });
    expect(prolongation.request.withCredentials).toBe(true);
    prolongation.flush({
      date_fin: '2027-02-12',
      statut: 'actif',
      jours_restants: 67,
    });
    await fixture.whenStable();
    expect(page.textContent).toContain('abonnement prolongé jusqu’au 12/02/2027');
    expect(page.textContent).toContain('au 12/02/2027');
  });

  it('affiche les réservations invité sans abonnement dans la liste de la séance', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/seances');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/annulees').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([
      {
        seance_id: 42,
        activite: 'Aquabike',
        date: '14/07/2026',
        heure_debut: '10:00',
        heure_fin: '11:00',
        places_max: 10,
        places_restantes: 9,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([
      {
        inscription_seance_id: 900,
        client_id: null,
        nom: 'Invité One shot',
        email: 'invite@test.be',
        abonnement_utilise: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions/annulees').flush([]);
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    expect(page.textContent).toContain('Clients inscrits (1)');
    expect(page.textContent).toContain('Invité One shot');
    expect(page.textContent).toContain('invite@test.be');
    expect(page.textContent).toContain('Invité · sans abonnement');

    page.querySelector<HTMLButtonElement>('.enrolled-heading button')!.click();
    await fixture.whenStable();
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([
      {
        inscription_seance_id: 900,
        client_id: null,
        nom: 'Invité One shot',
        email: 'invite@test.be',
        abonnement_utilise: false,
      },
      {
        inscription_seance_id: 901,
        client_id: 77,
        nom: 'Client One shot',
        email: 'client@test.be',
        abonnement_utilise: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([
      {
        seance_id: 42,
        activite: 'Aquabike',
        date: '14/07/2026',
        heure_debut: '10:00',
        heure_fin: '11:00',
        places_max: 10,
        places_restantes: 8,
      },
    ]);
    await fixture.whenStable();

    expect(page.textContent).toContain('Clients inscrits (2)');
    expect(page.textContent).toContain('Client One shot');
  });

  it('navigue vers chaque page dédiée depuis la navigation latérale', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);

    const chargerPage = async (): Promise<void> => {
      http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
      http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
      http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
      http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
      if (
        TestBed.inject(Router).url === '/gestionnaire' ||
        TestBed.inject(Router).url === '/gestionnaire/abonnements'
      ) {
        http.expectOne('http://localhost:3000/gestionnaire/abonnements').flush([]);
      }
      if (TestBed.inject(Router).url === '/gestionnaire/statistiques') {
        http.expectOne('http://localhost:3000/gestionnaire/statistiques').flush({
          periode_debut: '2026-01-01',
          periode_fin: '2026-03-31',
          seances_totales: 12,
          seances_annulees: 2,
          taux_annulation: 16.7,
          reservations: 6,
          places_totales: 60,
          taux_remplissage: 10,
          clients_total: 3,
          clients_actifs: 2,
          clients_inactifs: 1,
          taux_inactivite: 33.3,
          activites: [
            {
              activite: 'Aquagym',
              seances_planifiees: 10,
              seances_annulees: 2,
              reservations: 6,
              places_totales: 60,
              taux_remplissage: 10,
            },
          ],
        });
      }
      if (TestBed.inject(Router).url === '/gestionnaire/seances') {
        http.expectOne('http://localhost:3000/gestionnaire/seances/annulees').flush([]);
      }
      await fixture.whenStable();
    };

    await fixture.whenStable();
    await chargerPage();
    const apercu = harness.routeNativeElement!;
    expect(apercu.querySelector('h1')?.textContent).toContain('Bonjour');
    expect(apercu.querySelector('.schedule-card')).not.toBeNull();
    expect(apercu.querySelector('.lower-grid')).not.toBeNull();
    expect(apercu.querySelector('.closure-manager')).not.toBeNull();
    expect(apercu.querySelector('.historique-seances')).toBeNull();
    expect(apercu.textContent).toContain('Abonnements');
    expect(
      apercu.querySelector('.lower-grid a[routerLink="/gestionnaire/clients"]'),
    ).not.toBeNull();

    const destinations = [
      ['/gestionnaire/seances', 'Les prochaines séances'],
      ['/gestionnaire/clients', 'Clients'],
      ['/gestionnaire/abonnements', 'Abonnements des clients'],
      ['/gestionnaire/statistiques', 'Statistiques des séances'],
      ['/gestionnaire/fermetures', 'Périodes de congé et de fermeture'],
      ['/gestionnaire', 'Bonjour'],
    ];

    for (const [url, titre] of destinations) {
      const lien = harness.routeNativeElement?.querySelector<HTMLAnchorElement>(
        `.side-nav a[routerLink="${url}"]`,
      );
      expect(lien).not.toBeNull();
      lien!.click();
      await fixture.whenStable();

      expect(TestBed.inject(Router).url).toBe(url);
      await chargerPage();
      const page = harness.routeNativeElement!;
      expect(page.querySelector('h1')?.textContent).toContain(titre);
      expect(page.querySelector('.historique-seances') !== null).toBe(
        url === '/gestionnaire/seances',
      );
      if (url === '/gestionnaire/clients') {
        expect(page.querySelector('.empty-state')?.textContent).toContain(
          'Aucun client disponible',
        );
      }
      if (url === '/gestionnaire/statistiques') {
        expect(page.querySelector('.analytics-table-wrap')?.textContent).toContain('Aquagym');
        expect(page.textContent).toContain('Comptes sans réservation récente');
        expect(page.textContent).toContain('01/01/2026');
        const lienAnnulees = page.querySelector<HTMLAnchorElement>(
          'a[routerLink="/gestionnaire/seances"][fragment="seances-annulees"]',
        );
        expect(lienAnnulees).not.toBeNull();
        expect(lienAnnulees?.textContent).toContain('Voir les séances annulées');
      }
      expect(
        page.querySelector(`.side-nav a[routerLink="${url}"]`)?.getAttribute('aria-current'),
      ).toBe('location');
    }
  });

  it('réactive une séance annulée autorisée et bloque celles sous fermeture', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/seances');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/annulees').flush([
      {
        seance_id: 31,
        activite: 'Aquagym',
        date: '21/12/2026',
        heure_debut: '10:00',
        heure_fin: '11:00',
        motif_annulation: 'Fermeture de test',
        motif_blocage_reactivation: null,
      },
      {
        seance_id: 32,
        activite: 'Aquabike',
        date: '22/12/2026',
        heure_debut: '11:00',
        heure_fin: '11:45',
        motif_annulation: 'Congés annuels',
        motif_blocage_reactivation: 'Une période de fermeture couvre cette date.',
      },
    ]);
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    expect(page.querySelector('.historique-seances')?.textContent).toContain(
      'Historique des séances annulées',
    );
    const boutons = page.querySelectorAll<HTMLButtonElement>('.annulled-session-list button');
    expect(boutons).toHaveLength(2);
    expect(boutons[0].disabled).toBe(false);
    expect(boutons[1].disabled).toBe(true);
    expect(page.textContent).toContain('Une période de fermeture couvre cette date.');

    boutons[0].click();
    await fixture.whenStable();
    const reactivation = http.expectOne({
      method: 'PUT',
      url: 'http://localhost:3000/gestionnaire/seances/31/reactiver',
    });
    expect(reactivation.request.withCredentials).toBe(true);
    reactivation.flush(null);

    http.expectOne('http://localhost:3000/gestionnaire/seances/annulees').flush([
      {
        seance_id: 32,
        activite: 'Aquabike',
        date: '22/12/2026',
        heure_debut: '11:00',
        heure_fin: '11:45',
        motif_annulation: 'Congés annuels',
        motif_blocage_reactivation: 'Une période de fermeture couvre cette date.',
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    await fixture.whenStable();

    expect(page.textContent).toContain('Séance réactivée.');
    expect(page.textContent).toContain('Les inscriptions annulées ne sont pas restaurées');
  });

  it('navigue vers les séances annulées depuis les statistiques', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/statistiques');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/statistiques').flush({
      periode_debut: '2026-01-01',
      periode_fin: '2026-03-31',
      seances_totales: 12,
      seances_annulees: 2,
      taux_annulation: 16.7,
      reservations: 6,
      places_totales: 60,
      taux_remplissage: 10,
      clients_total: 3,
      clients_actifs: 2,
      clients_inactifs: 1,
      taux_inactivite: 33.3,
      activites: [],
    });
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    const bouton = page.querySelector<HTMLAnchorElement>(
      'a[routerLink="/gestionnaire/seances"][fragment="seances-annulees"]',
    );
    expect(bouton).not.toBeNull();
    bouton!.click();
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/gestionnaire/seances#seances-annulees');
    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/seances/annulees').flush([]);
    await fixture.whenStable();

    expect(harness.routeNativeElement?.querySelector('#seances-annulees')).not.toBeNull();
  });

  it('navigue vers les clients inactifs depuis les statistiques et filtre la liste', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/statistiques');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/statistiques').flush({
      periode_debut: '2026-01-01',
      periode_fin: '2026-03-31',
      seances_totales: 12,
      seances_annulees: 2,
      taux_annulation: 16.7,
      reservations: 6,
      places_totales: 60,
      taux_remplissage: 10,
      clients_total: 2,
      clients_actifs: 1,
      clients_inactifs: 1,
      taux_inactivite: 50,
      activites: [],
    });
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    const selectPeriodeStats = page.querySelector<HTMLSelectElement>('#periode-statistiques')!;
    selectPeriodeStats.value = 'mois';
    selectPeriodeStats.dispatchEvent(new Event('change'));
    http.expectOne('http://localhost:3000/gestionnaire/statistiques?periode=mois').flush({
      periode_debut: '2026-03-02',
      periode_fin: '2026-03-31',
      seances_totales: 5,
      seances_annulees: 0,
      taux_annulation: 0,
      reservations: 2,
      places_totales: 30,
      taux_remplissage: 6.7,
      clients_total: 2,
      clients_actifs: 1,
      clients_inactifs: 1,
      taux_inactivite: 50,
      activites: [],
    });
    await fixture.whenStable();

    const bouton = page.querySelector<HTMLAnchorElement>(
      '.analytics-summary a[routerLink="/gestionnaire/clients"]',
    );
    expect(bouton).not.toBeNull();
    expect(bouton?.textContent).toContain('Voir les clients');
    bouton!.click();
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/gestionnaire/clients?filtre=inactifs&periode=mois');
    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients?periode=mois').flush([
      {
        client_id: 1,
        nom: 'Alice Active',
        email: 'alice@example.test',
        role: 'client',
        a_reservation_recente: true,
      },
      {
        client_id: 2,
        nom: 'Bob Inactif',
        email: 'bob@example.test',
        role: 'client',
        a_reservation_recente: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    await fixture.whenStable();

    const pageClients = harness.routeNativeElement!;
    const select = pageClients.querySelector<HTMLSelectElement>('#filtre-statut-clients')!;
    const selectPeriodeClients = pageClients.querySelector<HTMLSelectElement>(
      '#periode-clients-inactifs',
    )!;
    expect(select.value).toBe('inactifs');
    expect(selectPeriodeClients).not.toBeNull();
    expect(selectPeriodeClients.value).toBe('mois');
    expect(pageClients.textContent).toContain('Bob Inactif');
    expect(pageClients.textContent).not.toContain('Alice Active');

    selectPeriodeClients.value = 'semaine';
    selectPeriodeClients.dispatchEvent(new Event('change'));
    http.expectOne('http://localhost:3000/gestionnaire/clients?periode=semaine').flush([
      {
        client_id: 1,
        nom: 'Alice Active',
        email: 'alice@example.test',
        role: 'client',
        a_reservation_recente: false,
      },
      {
        client_id: 2,
        nom: 'Bob Inactif',
        email: 'bob@example.test',
        role: 'client',
        a_reservation_recente: false,
      },
    ]);
    await fixture.whenStable();

    expect(pageClients.textContent).toContain('Alice Active');
    expect(pageClients.textContent).toContain('Bob Inactif');

    select.value = 'tous';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(pageClients.querySelector('#periode-clients-inactifs')).toBeNull();
    expect(pageClients.textContent).toContain('Alice Active');
    expect(pageClients.textContent).toContain('Bob Inactif');
  });

  it('permet de changer la période des statistiques', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/statistiques');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/statistiques').flush({
      periode_debut: '2026-01-01',
      periode_fin: '2026-03-31',
      seances_totales: 12,
      seances_annulees: 2,
      taux_annulation: 16.7,
      reservations: 6,
      places_totales: 60,
      taux_remplissage: 10,
      clients_total: 2,
      clients_actifs: 1,
      clients_inactifs: 1,
      taux_inactivite: 50,
      activites: [],
    });
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    const select = page.querySelector<HTMLSelectElement>('#periode-statistiques')!;
    expect(select.value).toBe('90_jours');

    select.value = 'semaine';
    select.dispatchEvent(new Event('change'));
    http.expectOne('http://localhost:3000/gestionnaire/statistiques?periode=semaine').flush({
      periode_debut: '2026-03-25',
      periode_fin: '2026-03-31',
      seances_totales: 4,
      seances_annulees: 0,
      taux_annulation: 0,
      reservations: 8,
      places_totales: 40,
      taux_remplissage: 20,
      clients_total: 2,
      clients_actifs: 2,
      clients_inactifs: 0,
      taux_inactivite: 0,
      activites: [],
    });
    await fixture.whenStable();

    expect(page.querySelector('.coming-badge')?.textContent).toContain('1 semaine');
    expect(page.textContent).toContain('25/03/2026');
    expect(page.textContent).toContain('20,0 %');
  });

  it('supprime et anonymise un compte client depuis la section clients', async () => {
    const harness = await RouterTestingHarness.create('/gestionnaire/clients');
    const fixture = harness.fixture;
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush(profilGestionnaire);
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([
      {
        client_id: 21,
        nom: 'Claire Martin',
        email: 'claire@example.test',
        role: 'client',
        a_reservation_recente: true,
      },
      {
        client_id: 22,
        nom: 'Lucas Petit',
        email: 'lucas@example.test',
        role: 'client',
        a_reservation_recente: false,
      },
    ]);
    http.expectOne('http://localhost:3000/gestionnaire/fermetures').flush([]);
    await fixture.whenStable();

    const page = harness.routeNativeElement!;
    const boutonSupprimer = page.querySelector<HTMLButtonElement>('.enrolled-clients button');
    expect(boutonSupprimer?.textContent).toContain('Supprimer');
    boutonSupprimer!.click();
    await fixture.whenStable();

    expect(page.textContent).toContain('Supprimer et anonymiser ce compte ?');
    const boutonConfirmer = page.querySelector<HTMLButtonElement>(
      '.withdraw-confirmation .button-danger',
    )!;
    boutonConfirmer.click();

    const requete = http.expectOne({
      method: 'DELETE',
      url: 'http://localhost:3000/gestionnaire/clients/21',
    });
    requete.flush({ client_id: 21, reservations_annulees: 2 });
    await fixture.whenStable();

    expect(page.textContent).toContain('Compte client supprimé et anonymisé (2 réservation(s) annulée(s)).');
    expect(page.textContent).not.toContain('Claire Martin');
    expect(page.textContent).toContain('Lucas Petit');
  });
});

const profilGestionnaire = {
  id: 8,
  name: 'Équipe Gestionnaire',
  email: 'gestionnaire@kineline.test',
  role: 'gestionnaire',
};
