import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { TitrePage } from './i18n/titre-page';
import { Seance } from './models/aqualine.model';
import { authInterceptor } from './services/auth.interceptor';
import { AuthService } from './services/auth.service';

describe('App', () => {
  beforeEach(async () => {
    localStorage.removeItem('kineline.auth-session');
    localStorage.removeItem('kineline.langue');
    // Il est déjà lundi à Bruxelles, même si la date UTC est encore dimanche.
    vi.setSystemTime(new Date('2026-03-29T22:30:00Z'));
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: TitleStrategy, useClass: TitrePage },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    localStorage.removeItem('kineline.langue');
    vi.useRealTimers();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('bascule la page et son titre en néerlandais sans vider le formulaire', async () => {
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    await router.navigateByUrl('/connexion');
    await fixture.whenStable();

    const email = page.querySelector<HTMLInputElement>('#login-email')!;
    const motDePasse = page.querySelector<HTMLInputElement>('#login-password')!;
    email.value = 'client@example.com';
    motDePasse.value = 'mot-de-passe';
    email.dispatchEvent(new Event('input'));
    motDePasse.dispatchEvent(new Event('input'));
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    http
      .expectOne('http://localhost:3000/auth/login')
      .flush(
        { error: 'Email ou mot de passe invalide.' },
        { status: 401, statusText: 'Unauthorized' },
      );
    await fixture.whenStable();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Email ou mot de passe invalide.',
    );

    const boutonNl = page.querySelector<HTMLButtonElement>('.language-switch button[lang="nl"]')!;
    boutonNl.click();
    await fixture.whenStable();
    expect(router.url).toBe('/connexion');
    expect(page.querySelector('#auth-title')?.textContent).toContain('Blij u terug te zien');
    expect(page.querySelector('#login-email')).toBe(email);
    expect(email.value).toBe('client@example.com');
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Ongeldig e-mailadres of wachtwoord.',
    );
    expect(document.documentElement.lang).toBe('nl');
    expect(document.title).toBe('Aanmelden | Kineline');
    expect(boutonNl.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('kineline.langue')).toBe('nl');

    await router.navigateByUrl('/');
    await fixture.whenStable();
    expect(page.querySelector('h1')?.textContent).toContain('Drie manieren om te bewegen');
    expect(document.title).toBe('Kineline');
  });

  it('reprend la préférence enregistrée et permet de revenir au français', async () => {
    localStorage.setItem('kineline.langue', 'nl');
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    await TestBed.inject(Router).navigateByUrl('/connexion');
    await fixture.whenStable();
    expect(page.querySelector('.activity-menu summary')?.textContent).toBe('Activiteiten');

    page.querySelector<HTMLButtonElement>('.language-switch button[lang="fr"]')!.click();
    await fixture.whenStable();
    expect(page.querySelector('.activity-menu summary')?.textContent).toBe('Activités');
    expect(document.documentElement.lang).toBe('fr');
    expect(document.title).toBe('Connexion | Kineline');
    expect(localStorage.getItem('kineline.langue')).toBe('fr');
  });

  it('traduit le calendrier et les jours fériés sans recharger le planning', async () => {
    vi.setSystemTime(new Date('2026-04-06T09:00:00Z'));
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    await TestBed.inject(Router).navigateByUrl('/seances/aquabike');
    await fixture.whenStable();

    const periode = 'du=2026-04-06&au=2026-04-12';
    http
      .expectOne(`http://localhost:3000/reservations/seances?activite=aquabike&${periode}`)
      .flush([]);
    http
      .expectOne(`http://localhost:3000/seances/jours-feries?${periode}`)
      .flush([{ date: '2026-04-06', nom: 'Lundi de Pâques' }]);
    http.expectOne(`http://localhost:3000/seances/fermetures?${periode}`).flush([]);
    await fixture.whenStable();

    page.querySelector<HTMLButtonElement>('.language-switch button[lang="nl"]')!.click();
    await fixture.whenStable();

    expect(page.querySelector('h1')?.textContent).toContain('Sessies Aquabike');
    expect(page.querySelector('#week-heading')?.textContent).toContain('april');
    expect(page.querySelector('.day-name')?.textContent).toBe('maandag');
    expect(page.querySelector('.holiday-label')?.textContent).toContain('Paasmaandag');
    http.expectNone((req) => req.url.startsWith('http://localhost:3000'));
  });

  it('affiche un lien vers les séances de chacune des trois activités', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Trois façons de bouger');
    expect(compiled.querySelector('.activity-menu summary')?.textContent).toContain('Activités');
    expect(compiled.querySelector('.activity-menu')?.hasAttribute('open')).toBe(false);
    const destinations = Array.from(compiled.querySelectorAll('a.schedule-link'), (lien) =>
      lien.getAttribute('href'),
    );
    expect(destinations).toEqual(['/seances/aquabike', '/seances/aquapower', '/seances/aquagym']);

    const menu = compiled.querySelector<HTMLDetailsElement>('.activity-menu')!;
    menu.querySelector('summary')!.dispatchEvent(new MouseEvent('click'));
    expect(menu.open).toBe(true);
    expect(
      Array.from(menu.querySelectorAll<HTMLAnchorElement>('.activity-submenu a'), (lien) =>
        lien.textContent?.trim(),
      ),
    ).toEqual(['Aquabike', 'Aquapower', 'Aquagym']);
    expect(compiled.querySelector('.nav a[href="/#contact"]')).toBeNull();
  });

  it('replie le menu des activités lors d’un clic extérieur', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/connexion');
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    const menu = page.querySelector<HTMLDetailsElement>('.activity-menu')!;
    menu.querySelector('summary')!.click();
    expect(menu.open).toBe(true);
    menu.querySelector<HTMLElement>('.activity-submenu')!.click();
    expect(menu.open).toBe(true);
    page.querySelector<HTMLElement>('.topbar')!.click();
    expect(menu.open).toBe(false);
  });

  it('affiche Mes réservations uniquement lorsque le client est connecté', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('.nav a[href="/abonnements"]')?.textContent?.trim()).toBe(
      'Abonnements',
    );
    expect(page.querySelector('a[href="/reservations"]')).toBeNull();

    TestBed.inject(AuthService).storeSession({
      access_token: 'demo-token',
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: 8, name: 'Test User', email: 'test@example.com', role: 'client' },
    });
    fixture.detectChanges();

    expect(page.querySelector('.user-greeting')?.textContent?.trim()).toBe('Test User');
    expect(page.querySelector('.user-greeting')?.getAttribute('aria-label')).toBe(
      'Compte connecté : Test User',
    );
    expect(page.querySelector('.nav a[href="/abonnements"]')?.textContent?.trim()).toBe(
      'Abonnements',
    );
    expect(page.querySelector('a[href="/reservations"]')?.textContent).toContain(
      'Mes réservations',
    );
  });

  it('affiche le lien gestionnaire uniquement pour un compte gestionnaire', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('nav a[href="/gestionnaire"]')).toBeNull();

    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-gestionnaire',
      token_type: 'Bearer',
      expires_in: 3600,
      user: {
        id: 9,
        name: 'Gestionnaire',
        email: 'gestionnaire@example.test',
        role: 'gestionnaire',
      },
    });
    fixture.detectChanges();

    expect(page.querySelector('nav a[href="/gestionnaire"]')?.textContent).toContain(
      'Gestionnaire',
    );
  });

  it('protège l’espace étudiant et affiche son lien uniquement au rôle étudiant', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const auth = TestBed.inject(AuthService);
    const page = fixture.nativeElement as HTMLElement;

    auth.storeSession({
      access_token: 'jeton-client',
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: 8, name: 'Client Test', email: 'client@test.test', role: 'client' },
    });
    fixture.detectChanges();
    expect(page.querySelector('nav a[href="/etudiant"]')).toBeNull();
    await router.navigateByUrl('/etudiant');
    await fixture.whenStable();
    expect(router.url).toBe('/');

    auth.storeSession({
      access_token: 'jeton-etudiant',
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: 21, name: 'Étudiante Test', email: 'etudiante@test.test', role: 'etudiant' },
    });
    fixture.detectChanges();
    expect(page.querySelector('nav a[href="/etudiant"]')?.textContent).toContain('Espace étudiant');

    await router.navigateByUrl('/etudiant');
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/seances?du=2026-03-30&au=2026-04-05')
      .flush([]);
    await fixture.whenStable();
    expect(router.url).toBe('/etudiant');
    expect(page.querySelector('h1')?.textContent).toContain('Présences aux séances');
  });

  it('revient à l’accueil en cliquant sur le logo Kineline', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/connexion');
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLAnchorElement>('.brand')!.click();
    await fixture.whenStable();

    expect(router.url).toBe('/');
    expect(page.querySelector('h1')?.textContent).toContain('Trois façons de bouger');
  });

  it('redirige un visiteur qui ouvre directement la page des réservations', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/reservations');
    await fixture.whenStable();

    expect(router.url).toBe('/connexion');
    expect(fixture.nativeElement.querySelector('nav a[href="/reservations"]')).toBeNull();
    TestBed.inject(HttpTestingController).expectNone('http://localhost:3000/reservations');
  });

  it('affiche le lien des réservations pendant la session et redirige à la déconnexion', async () => {
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test', role: 'client' },
    });
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/reservations');
    await fixture.whenStable();

    const requete = TestBed.inject(HttpTestingController).expectOne({
      method: 'GET',
      url: 'http://localhost:3000/reservations',
    });
    expect(requete.request.headers.get('Authorization')).toBe('Bearer jeton-de-test');
    requete.flush([]);
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/reservations/liste-attente')
      .flush([]);
    await fixture.whenStable();

    expect(page.querySelector('nav a[href="/reservations"]')?.textContent).toBe('Mes réservations');
    expect(page.querySelector('[role="status"]')?.textContent).toContain(
      'Vous n’avez pas encore de réservation.',
    );
    page.querySelector<HTMLButtonElement>('.logout-button')?.click();
    await fixture.whenStable();

    expect(router.url).toBe('/connexion');
    expect(page.querySelector('nav a[href="/reservations"]')).toBeNull();
  });

  it('charge la semaine de Bruxelles puis permet de passer à la suivante et de revenir', async () => {
    const fixture = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    await TestBed.inject(Router).navigateByUrl('/seances/aquabike');
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    const navigation = page.querySelectorAll<HTMLAnchorElement>('.topbar nav a');
    expect(
      Array.from(page.querySelectorAll<HTMLAnchorElement>('.activity-submenu a'), (lien) =>
        lien.getAttribute('href'),
      ),
    ).toEqual(['/#aquabike', '/#aquapower', '/#aquagym']);
    expect(Array.from(navigation, (lien) => lien.getAttribute('href'))).toEqual([
      '/#aquabike',
      '/#aquapower',
      '/#aquagym',
      '/abonnements',
      '/connexion',
    ]);
    expect(page.querySelector('.nav a[href="/seances/aquabike#contact"]')).toBeNull();
    expect(page.querySelector('footer#contact')?.textContent).toContain('info@kineline.be');
    expect(page.querySelector('h1')?.textContent).toContain('Séances Aquabike');
    expect(page.querySelector('[role="status"]')?.textContent).toContain('Chargement');
    const premiereSemaine =
      'http://localhost:3000/reservations/seances?activite=aquabike&du=2026-03-30&au=2026-04-05';
    const joursFeries = 'http://localhost:3000/seances/jours-feries';
    const fermetures = 'http://localhost:3000/seances/fermetures';
    const seance: Seance = {
      seance_id: 1,
      activite: 'aquabike',
      date: '2026-03-30',
      heure_debut: '18:30',
      heure_fin: '19:15',
      etat: 'planifiee',
      motif_annulation: null,
      places_max: 16,
      places_restantes: 15,
    };
    http.expectOne(premiereSemaine).flush([
      { ...seance, seance_id: 2, heure_debut: '00:00', heure_fin: '00:45' },
      seance,
      { ...seance, seance_id: 3, heure_debut: '19:30', heure_fin: '20:15', etat: 'annulee' },
      {
        ...seance,
        seance_id: 4,
        heure_debut: '20:15',
        heure_fin: '21:00',
        places_restantes: 0,
      },
    ]);
    http.expectOne(`${joursFeries}?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${fermetures}?du=2026-03-30&au=2026-04-05`).flush([]);
    await fixture.whenStable();

    const dates = Array.from(page.querySelectorAll('.day h3 time'), (jour) =>
      jour.getAttribute('datetime'),
    );
    expect(dates).toEqual([
      '2026-03-30',
      '2026-03-31',
      '2026-04-01',
      '2026-04-02',
      '2026-04-03',
      '2026-04-04',
      '2026-04-05',
    ]);
    expect(page.querySelector('time[aria-current="date"]')?.getAttribute('datetime')).toBe(
      dates[0],
    );
    expect(page.querySelectorAll('.day li')).toHaveLength(3);
    expect(page.querySelector('.day h3 time')?.getAttribute('datetime')).toBe('2026-03-30');
    expect(page.querySelector('.day ul')?.textContent).toContain('Annulée');
    expect(page.querySelector('.day ul')?.textContent).not.toContain('00:00');
    expect(page.querySelector<HTMLButtonElement>('.session-actions button')?.disabled).toBe(false);
    expect(page.querySelectorAll('.session-actions button')).toHaveLength(1);
    expect(page.querySelector('.day ul')?.textContent).toContain('Complet');
    const [precedente, suivante] = page.querySelectorAll<HTMLButtonElement>('.week-actions button');
    expect(precedente.getAttribute('aria-disabled')).toBe('true');

    suivante.click();
    await fixture.whenStable();
    http
      .expectOne(
        'http://localhost:3000/reservations/seances?activite=aquabike&du=2026-04-06&au=2026-04-12',
      )
      .flush([]);
    http
      .expectOne(`${joursFeries}?du=2026-04-06&au=2026-04-12`)
      .flush([{ date: '2026-04-06', nom: 'Lundi de Pâques' }]);
    http.expectOne(`${fermetures}?du=2026-04-06&au=2026-04-12`).flush([
      {
        date_debut: '2026-04-06',
        date_fin: '2026-04-07',
        motif: 'Vacances de printemps',
      },
    ]);
    await fixture.whenStable();
    expect(page.querySelectorAll('.day')).toHaveLength(7);
    expect(page.querySelector('.day.today')).toBeNull();
    expect(page.querySelector('.day.holiday time')?.getAttribute('datetime')).toBe('2026-04-06');
    expect(page.querySelector('.holiday-label')?.textContent).toContain('Jour férié');
    expect(page.querySelector('.holiday-label')?.textContent).toContain('Lundi de Pâques');
    expect(page.querySelector('.closure-label')?.textContent).toContain('Vacances de printemps');
    expect(page.querySelector('.closure-label')?.textContent).toContain('Fermeture du centre');
    expect(page.querySelector('[role="status"]')?.textContent).not.toContain(
      'Aucune séance à venir',
    );
    expect(precedente.getAttribute('aria-disabled')).toBe('false');

    precedente.click();
    await fixture.whenStable();
    http.expectOne(`${joursFeries}?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${fermetures}?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(premiereSemaine).flush(null, { status: 500, statusText: 'Erreur serveur' });
    await fixture.whenStable();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Impossible de charger');

    page.querySelector<HTMLAnchorElement>('.activity-submenu a[href="/#aquagym"]')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/#aquagym');
    expect(page.querySelectorAll('footer#contact')).toHaveLength(1);
  });

  it('demande au client sans crédit d’accepter le prix avant de rejoindre la file', async () => {
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test', role: 'client' },
    });
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000';
    const semaine = 'du=2026-03-30&au=2026-04-05';
    const seance: Seance = {
      seance_id: 12,
      activite: 'aquabike',
      date: '2026-04-03',
      heure_debut: '18:30',
      heure_fin: '19:15',
      etat: 'planifiee',
      places_max: 1,
      places_restantes: 0,
      motif_annulation: null,
    };
    const chargerPlanning = (attentes: { seance_id: number }[]) => {
      http.expectOne(`${api}/reservations/seances?activite=aquabike&${semaine}`).flush([seance]);
      http.expectOne(`${api}/seances/jours-feries?${semaine}`).flush([]);
      http.expectOne(`${api}/seances/fermetures?${semaine}`).flush([]);
      http.expectOne(`${api}/reservations`).flush([]);
      http.expectOne(`${api}/reservations/liste-attente`).flush(attentes);
    };

    await TestBed.inject(Router).navigateByUrl('/seances/aquabike');
    await fixture.whenStable();
    chargerPlanning([]);
    await fixture.whenStable();
    const dialogue = page.querySelector('dialog')!;
    dialogue.showModal = () => dialogue.setAttribute('open', '');
    page.querySelector<HTMLButtonElement>('.session-actions button')!.click();
    http.expectOne(`${api}/reservations/credits?seance_id=12`).flush({
      abonnement_valide: false,
      seances_restantes: 0,
      code_erreur: 'abonnement_absent',
      tarif_unitaire_centimes: 1700,
    });
    await fixture.whenStable();

    const accord = dialogue.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const joindre = dialogue.querySelector<HTMLButtonElement>('.dialog-actions button:last-child')!;
    expect(joindre.disabled).toBe(true);
    expect(dialogue.textContent).toContain('17,00');

    accord.click();
    await fixture.whenStable();
    expect(joindre.disabled).toBe(false);
    joindre.click();
    const demande = http.expectOne({ method: 'POST', url: `${api}/reservations/liste-attente/12` });
    expect(demande.request.body).toEqual({ tarif_accepte_centimes: 1700 });
    demande.flush(null, { status: 201, statusText: 'Created' });
    await fixture.whenStable();
    chargerPlanning([{ seance_id: seance.seance_id }]);
    await fixture.whenStable();
    expect(dialogue.textContent).toContain('Vous êtes sur la liste d’attente.');
    expect(page.querySelector('.session-actions')?.textContent).toContain('En liste d’attente');
  });

  it('active un abonnement après la simulation du paiement lié à une séance', async () => {
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test', role: 'client' },
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000';
    await router.navigateByUrl('/seances/aquabike');
    await fixture.whenStable();

    http
      .expectOne(
        `${api}/reservations/seances?activite=aquabike&du=2026-03-30&au=2026-04-05`,
      )
      .flush([
        {
          seance_id: 44,
          activite: 'aquabike',
          date: '2026-04-03',
          heure_debut: '18:30',
          heure_fin: '19:15',
          etat: 'planifiee',
          places_max: 16,
          places_restantes: 15,
          motif_annulation: null,
        },
      ]);
    http.expectOne(`${api}/seances/jours-feries?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${api}/seances/fermetures?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${api}/reservations`).flush([]);
    http.expectOne(`${api}/reservations/liste-attente`).flush([]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    const dialogue = page.querySelector('dialog')!;
    dialogue.showModal = () => dialogue.setAttribute('open', '');
    page.querySelector<HTMLButtonElement>('.session-actions button')!.click();
    http.expectOne(`${api}/reservations/credits?seance_id=44`).flush({
      abonnement_valide: false,
      seances_restantes: 0,
      code_erreur: 'abonnement_absent',
      tarif_unitaire_centimes: 1700,
    });
    await fixture.whenStable();
    http.expectOne(`${api}/abonnements`).flush([
      {
        code: 'aquabike',
        nom: 'Aquabike',
        formules: [
          { abonnement_id: 6, nombre_seance: 1, prix_centimes: 1700, duree_jours: 1 },
          { abonnement_id: 7, nombre_seance: 10, prix_centimes: 11000, duree_jours: 42 },
        ],
      },
    ]);
    await fixture.whenStable();

    const formule = dialogue.querySelector<HTMLInputElement>('input[type="radio"]')!;
    formule.checked = true;
    formule.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    const continuer = Array.from(dialogue.querySelectorAll('button')).find((button) =>
      button.textContent.includes('Continuer vers le paiement'),
    )!;
    expect(continuer.disabled).toBe(false);
    continuer.click();
    await fixture.whenStable();
    expect(router.url).toBe('/paiement');
    expect(page.querySelector('.amount')?.textContent?.trim()).toBe('110,00 €');

    page.querySelectorAll<HTMLButtonElement>('.payment-actions button')[1].click();
    const paiement = http.expectOne({
      method: 'POST',
      url: `${api}/abonnements/simulation`,
    });
    expect(paiement.request.body).toEqual({
      abonnement_id: 7,
      seance_id: 44,
      mode_paiement: 'en_ligne',
    });
    paiement.flush({
      statut: 'paye',
      reservation_effectuee: true,
      code_erreur: null,
      activite: 'aquabike',
    });
    await fixture.whenStable();
    expect(page.textContent).toContain('votre abonnement est activé');
    expect(page.textContent).toContain('La séance choisie est également réservée.');
  });

  it('réserve directement et débite le crédit de l’abonnement existant', async () => {
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test', role: 'client' },
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000';
    await router.navigateByUrl('/seances/aquabike');
    await fixture.whenStable();

    http
      .expectOne(
        `${api}/reservations/seances?activite=aquabike&du=2026-03-30&au=2026-04-05`,
      )
      .flush([
        {
          seance_id: 45,
          activite: 'aquabike',
          date: '2026-04-03',
          heure_debut: '18:30',
          heure_fin: '19:15',
          etat: 'planifiee',
          places_max: 16,
          places_restantes: 15,
          motif_annulation: null,
        },
      ]);
    http.expectOne(`${api}/seances/jours-feries?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${api}/seances/fermetures?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${api}/reservations`).flush([]);
    http.expectOne(`${api}/reservations/liste-attente`).flush([]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    const dialogue = page.querySelector('dialog')!;
    dialogue.showModal = () => dialogue.setAttribute('open', '');
    page.querySelector<HTMLButtonElement>('.session-actions button')!.click();
    http.expectOne(`${api}/reservations/credits?seance_id=45`).flush({
      abonnement_valide: true,
      seances_restantes: 2,
      code_erreur: null,
      tarif_unitaire_centimes: null,
    });
    await fixture.whenStable();
    expect(dialogue.querySelector('.credits-count')?.textContent).toContain('2');

    dialogue
      .querySelector<HTMLButtonElement>('.dialog-actions button:last-child')!
      .click();
    const reservation = http.expectOne({ method: 'POST', url: `${api}/reservations` });
    expect(reservation.request.body).toEqual({ seance_id: 45 });
    reservation.flush({
      inscription_seance_id: 91,
      seance_id: 45,
      seances_restantes: 1,
    });
    await fixture.whenStable();
    http
      .expectOne(
        `${api}/reservations/seances?activite=aquabike&du=2026-03-30&au=2026-04-05`,
      )
      .flush([
        {
          seance_id: 45,
          activite: 'aquabike',
          date: '2026-04-03',
          heure_debut: '18:30',
          heure_fin: '19:15',
          etat: 'planifiee',
          places_max: 16,
          places_restantes: 15,
          motif_annulation: null,
        },
      ]);
    http.expectOne(`${api}/seances/jours-feries?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${api}/seances/fermetures?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(`${api}/reservations`).flush([
      {
        inscription_seance_id: 91,
        seance_id: 45,
        activite: 'aquabike',
        date: '2026-04-03',
        heure_debut: '18:30',
        heure_fin: '19:15',
        etat: 'planifiee',
        motif_annulation: null,
        reservation_annulee: false,
        annulation_possible: true,
        inscrite_le: '2026-03-29T12:00:00Z',
        prix_unitaire_centimes: null,
      },
    ]);
    http.expectOne(`${api}/reservations/liste-attente`).flush([]);
    await fixture.whenStable();
    expect(router.url).toBe('/seances/aquabike');
    expect(page.querySelector('.amount')).toBeNull();
    expect(dialogue.textContent).toContain(
      'Votre réservation est confirmée. Un crédit de votre abonnement a été utilisé.',
    );
  });

  it('réserve comme invité puis confirme séparément une annulation depuis son lien', async () => {
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    await router.navigateByUrl('/seances/aquabike');
    await fixture.whenStable();

    const calendrier =
      'http://localhost:3000/reservations/seances?activite=aquabike&du=2026-03-30&au=2026-04-05';
    const joursFeries = 'http://localhost:3000/seances/jours-feries?du=2026-03-30&au=2026-04-05';
    const fermetures = 'http://localhost:3000/seances/fermetures?du=2026-03-30&au=2026-04-05';
    http.expectOne(calendrier).flush([
      {
        seance_id: 12,
        activite: 'aquabike',
        date: '2026-04-03',
        heure_debut: '18:30',
        heure_fin: '19:15',
        etat: 'planifiee',
        places_max: 16,
        places_restantes: 16,
        motif_annulation: null,
      },
    ]);
    http.expectOne(joursFeries).flush([]);
    http.expectOne(fermetures).flush([]);
    await fixture.whenStable();
    const dialogue = page.querySelector('dialog')!;
    // L’ouverture native du dialogue dépend du navigateur.
    dialogue.showModal = () => dialogue.setAttribute('open', '');
    page.querySelector<HTMLButtonElement>('.session-actions button')?.click();
    await fixture.whenStable();

    const catalogueAbonnements = [
      {
        code: 'aquabike',
        nom: 'Aquabike',
        formules: [
          { abonnement_id: 6, nombre_seance: 1, prix_centimes: 1700, duree_jours: 1 },
          { abonnement_id: 7, nombre_seance: 10, prix_centimes: 11000, duree_jours: 42 },
        ],
      },
    ];
    http.expectOne({ method: 'GET', url: 'http://localhost:3000/abonnements' }).flush(
      catalogueAbonnements,
    );
    await fixture.whenStable();
    dialogue.querySelector<HTMLButtonElement>('.guest-form button[type="button"]')!.click();
    http.expectOne({ method: 'GET', url: 'http://localhost:3000/abonnements' }).flush(
      catalogueAbonnements,
    );
    await fixture.whenStable();
    expect(dialogue.querySelector('input[type="radio"]')).not.toBeNull();
    const boutonSansAbonnement = Array.from(dialogue.querySelectorAll('button')).find(
      (bouton) => bouton.textContent.trim() === 'Réserver sans abonnement',
    );
    boutonSansAbonnement!.click();
    await fixture.whenStable();

    for (const [id, valeur] of Object.entries({
      'guest-first-name': 'Camille',
      'guest-name': 'Test',
      'guest-email': 'camille@kineline.test',
    })) {
      const champ = page.querySelector<HTMLInputElement>(`#${id}`)!;
      champ.value = valeur;
      champ.dispatchEvent(new Event('input'));
    }
    page.querySelector<HTMLFormElement>('.guest-form')!.dispatchEvent(new Event('submit'));
    const creer = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/reservations/invite',
    });
    expect(creer.request.body).toEqual({
      seance_id: 12,
      nom: 'Camille Test',
      email: 'camille@kineline.test',
    });
    creer.flush({ inscription_seance_id: 20, email_envoye: true, jeton_annulation: 'jeton-de-test' });
    await fixture.whenStable();
    expect(router.url).toBe('/paiement');
    expect(page.querySelector('.amount')?.textContent?.trim()).toBe('17,00 €');
    const boutonsPaiement = page.querySelectorAll<HTMLButtonElement>('.payment-actions button');
    expect(boutonsPaiement).toHaveLength(2);
    expect(boutonsPaiement[0].textContent?.trim()).toBe('Payer sur place');
    expect(boutonsPaiement[1].textContent?.trim()).toBe('Payer en ligne');
    boutonsPaiement[0].click();
    fixture.detectChanges();
    expect(page.textContent).toContain('Votre réservation est confirmée.');

    await router.navigateByUrl('/annulation-reservation#jeton-de-test');
    await fixture.whenStable();
    const urlInvite = 'http://localhost:3000/reservations/invite';
    const consultation = http.expectOne({ method: 'POST', url: `${urlInvite}/consultation` });
    expect(consultation.request.body).toEqual({ jeton: 'jeton-de-test' });
    consultation.flush({
      activite: 'Aquabike',
      date_seance: '03/04/2026',
      heure_debut: '18:30',
      annulation_possible: true,
      reservation_annulee: false,
    });
    await fixture.whenStable();
    http.expectNone(`${urlInvite}/annulation`);
    expect(page.querySelector('main')?.textContent).toContain('Aquabike');

    page.querySelector<HTMLButtonElement>('main button')?.click();
    const annulation = http.expectOne({ method: 'POST', url: `${urlInvite}/annulation` });
    expect(annulation.request.body).toEqual({ jeton: 'jeton-de-test' });
    annulation.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(page.querySelector('[role="status"]')?.textContent).toContain('a été annulée');
  });

  it('réserve deux places sans compte et annule une seule place depuis le lien commun', async () => {
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000';
    const semaine = 'du=2026-03-30&au=2026-04-05';
    const calendrier = `${api}/reservations/seances?activite=aquabike&${semaine}`;
    const invite = `${api}/reservations/invite`;
    const seance: Seance = {
      seance_id: 12,
      activite: 'aquabike',
      date: '2026-04-03',
      heure_debut: '18:30',
      heure_fin: '19:15',
      etat: 'planifiee',
      places_max: 2,
      places_restantes: 2,
      motif_annulation: null,
    };

    await router.navigateByUrl('/seances/aquabike');
    await fixture.whenStable();
    http.expectOne(calendrier).flush([seance]);
    http.expectOne(`${api}/seances/jours-feries?${semaine}`).flush([]);
    http.expectOne(`${api}/seances/fermetures?${semaine}`).flush([]);
    await fixture.whenStable();
    const dialogue = page.querySelector('dialog')!;
    dialogue.showModal = () => dialogue.setAttribute('open', '');
    page.querySelector<HTMLButtonElement>('.session-actions button')?.click();
    await fixture.whenStable();
    http.expectOne(`${api}/abonnements`).flush([
      {
        code: 'aquabike',
        nom: 'Aquabike',
        formules: [{ abonnement_id: 6, nombre_seance: 1, prix_centimes: 1700, duree_jours: 1 }],
      },
    ]);
    await fixture.whenStable();
    dialogue.querySelector<HTMLButtonElement>('.duo-option button')!.click();
    await fixture.whenStable();
    expect(dialogue.textContent).toContain('34,00');

    for (const [id, valeur] of Object.entries({
      'guest-first-name': 'Camille',
      'guest-name': 'Test',
      'guest-email': 'camille@kineline.test',
      'accompagnant-name': 'Lou Test',
    })) {
      const champ = dialogue.querySelector<HTMLInputElement>(`#${id}`)!;
      champ.value = valeur;
      champ.dispatchEvent(new Event('input'));
    }
    dialogue.querySelector('form')!.dispatchEvent(new Event('submit'));
    const creation = http.expectOne({ method: 'POST', url: invite });
    expect(creation.request.body).toEqual({
      seance_id: 12,
      nom: 'Camille Test',
      email: 'camille@kineline.test',
      accompagnant: { nom: 'Lou Test', tarif_unitaire_centimes: 1700 },
    });
    creation.flush({ inscription_seance_id: 20, email_envoye: false, jeton_annulation: 'jeton-duo' });
    await fixture.whenStable();
    http.expectOne(calendrier).flush([{ ...seance, places_restantes: 0 }]);
    http.expectOne(`${api}/seances/jours-feries?${semaine}`).flush([]);
    http.expectOne(`${api}/seances/fermetures?${semaine}`).flush([]);
    expect(dialogue.textContent).toContain('Les deux places sont réservées.');
    expect(dialogue.querySelector('a')?.getAttribute('href')).toBe(
      '/annulation-reservation#jeton-duo',
    );

    const reservation = {
      activite: 'Aquabike',
      date_seance: '03/04/2026',
      heure_debut: '18:30',
      annulation_possible: true,
      reservation_annulee: false,
      participants: [
        {
          inscription_seance_id: 20,
          nom: 'Camille Test',
          annulation_possible: true,
          reservation_annulee: false,
        },
        {
          inscription_seance_id: 21,
          nom: 'Lou Test',
          annulation_possible: true,
          reservation_annulee: false,
        },
      ],
    };
    await router.navigateByUrl('/annulation-reservation#jeton-duo');
    await fixture.whenStable();
    http.expectOne(`${invite}/consultation`).flush(reservation);
    await fixture.whenStable();
    page
      .querySelector<HTMLButtonElement>('button[aria-label="Annuler la place de Lou Test"]')!
      .click();
    const annulation = http.expectOne({ method: 'POST', url: `${invite}/annulation` });
    expect(annulation.request.body).toEqual({ jeton: 'jeton-duo', inscription_seance_id: 21 });
    annulation.flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne(`${invite}/consultation`).flush({
      ...reservation,
      participants: [
        reservation.participants[0],
        { ...reservation.participants[1], annulation_possible: false, reservation_annulee: true },
      ],
    });
    await fixture.whenStable();
    expect(
      page.querySelector('button[aria-label="Annuler la place de Camille Test"]'),
    ).not.toBeNull();
    expect(page.querySelector('button[aria-label="Annuler la place de Lou Test"]')).toBeNull();
  });
  it('affiche la page des abonnements et ses forfaits pour tout visiteur', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const page = fixture.nativeElement as HTMLElement;

    await router.navigateByUrl('/abonnements');
    await fixture.whenStable();

    expect(page.querySelector('h1')?.textContent).toContain('Nos abonnements et tarifs');
    expect(page.textContent).toContain('AQUABIKE');
    expect(page.textContent).toContain('17 €');
    expect(page.textContent).toContain('140 €');
    expect(page.textContent).toContain('110 €');
    expect(page.textContent).toContain('260 €');
    expect(page.textContent).toContain('440 €');
    expect(page.textContent).toContain('AQUAPOWER');
    expect(page.textContent).toContain('430 €');
    expect(page.textContent).toContain('AQUAGYM');
    expect(page.textContent).toContain('380 €');
    expect(page.textContent).toContain('5 AQUABIKE + 5 AQUAPOWER');
    expect(page.textContent).toContain('107,50 €');
    expect(page.textContent).not.toContain('Tarifs applicables dès');
    expect(page.textContent).not.toContain('Informations importantes');
    expect(page.querySelector('.my-subscriptions')).toBeNull();
    expect(page.querySelectorAll('.buy-button')).toHaveLength(4);

    page.querySelector<HTMLAnchorElement>('.buy-button')!.click();
    await fixture.whenStable();
    expect(router.url).toBe('/abonnements/acheter/aquabike');

    page.querySelector<HTMLButtonElement>('.pay-button')!.click();
    await fixture.whenStable();
    expect(page.querySelector('.auth-notice')?.textContent).toContain('connecté');
    const lienConnexion = page.querySelector<HTMLAnchorElement>('.login-redirect-button')!;
    expect(lienConnexion.getAttribute('href')).toBe(
      '/connexion?returnUrl=%2Fabonnements%2Facheter%2Faquabike',
    );
  });

  it('permet à un client connecté d’acheter un abonnement via le paiement simulé', async () => {
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test', role: 'client' },
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.nativeElement as HTMLElement;

    await router.navigateByUrl('/abonnements');
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/abonnements/mes').flush([
      {
        ligne_abonnement_id: 1,
        activite_code: 'aquapower',
        activite_nom: 'Aquapower',
        seances_total: 10,
        seances_restantes: 4,
        date_debut: '08/12/2026',
        date_fin: '23/03/2027',
        statut: 'ACTIF',
      },
      {
        ligne_abonnement_id: 2,
        activite_code: 'aquapower',
        activite_nom: 'Aquapower',
        seances_total: 10,
        seances_restantes: 10,
        date_debut: '24/03/2027',
        date_fin: '07/07/2027',
        statut: 'EN_ATTENTE',
      },
    ]);
    await fixture.whenStable();

    expect(page.querySelector('.my-subscriptions h2')?.textContent).toContain('Mes abonnements');
    expect(page.querySelector('.my-subscription-category h3')?.textContent).toContain('Aquapower');
    expect(page.querySelector('.my-subscriptions')?.textContent).toContain('Actif');
    expect(page.querySelector('.my-subscriptions')?.textContent).toContain('Prévu');

    const boutonsAcheter = Array.from(page.querySelectorAll<HTMLAnchorElement>('.buy-button'), (a) =>
      a.getAttribute('href'),
    );
    expect(boutonsAcheter).toEqual([
      '/abonnements/acheter/aquabike',
      '/abonnements/acheter/aquapower',
      '/abonnements/acheter/aquagym',
      '/abonnements/acheter/combine-5-5',
    ]);

    page.querySelector<HTMLAnchorElement>('.buy-button')!.click();
    await fixture.whenStable();
    expect(router.url).toBe('/abonnements/acheter/aquabike');
    expect(page.textContent).not.toContain('1 séance');
    expect(page.textContent).toContain('Bancontact');
    expect(page.textContent).toContain('Visa');
    expect(page.textContent).toContain('Mastercard');
    expect(page.textContent).toContain('Apple Pay');

    const radios = page.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(radios).toHaveLength(4);
    radios[1].click();
    await fixture.whenStable();

    const boutonPayer = page.querySelector<HTMLButtonElement>('.pay-button')!;
    expect(boutonPayer.textContent).toContain('110 €');
    let rappelRedirection: (() => void) | undefined;
    const espionTimeout = vi
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation(((fn: TimerHandler, delai?: number) => {
        if (delai === 3000 && typeof fn === 'function') {
          rappelRedirection = fn as () => void;
        }
        return 1 as unknown as ReturnType<typeof setTimeout>;
      }) as typeof setTimeout);
    boutonPayer.click();

    const requete = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/abonnements/demo',
    });
    expect(requete.request.body).toEqual({
      activite: 'aquabike',
      nombre_seance: 10,
      duree_jours: 42,
    });
    requete.flush({
      activite: 'aquabike',
      nombre_seance: 10,
      date_debut: '08/12/2026',
      date_fin: '19/01/2027',
    });
    await fixture.whenStable();

    expect(page.querySelector('.success-panel')?.textContent).toContain('Paiement confirmé');
    expect(page.querySelector('.success-panel')?.textContent).toContain('08/12/2026');
    expect(page.querySelector('.success-panel')?.textContent).toContain('19/01/2027');

    expect(rappelRedirection).toBeDefined();
    rappelRedirection!();
    espionTimeout.mockRestore();
    await fixture.whenStable();
    http.expectOne('http://localhost:3000/abonnements/mes').flush([]);
    await fixture.whenStable();
    expect(router.url).toBe('/abonnements');
  });

  it('affiche les bulles au clic sur n’importe quelle page', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/abonnements');
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelectorAll('.click-bubble')).toHaveLength(0);

    document.dispatchEvent(new MouseEvent('click', { clientX: 120, clientY: 240 }));
    await fixture.whenStable();

    expect(page.querySelectorAll('.click-bubble')).toHaveLength(9);
  });
});
