import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Gestionnaire } from './gestionnaire';

describe('Gestionnaire', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Gestionnaire],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('affiche la connexion quand aucune session gestionnaire n’existe', async () => {
    const fixture = TestBed.createComponent(Gestionnaire);
    await fixture.whenStable();

    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/gestionnaire/auth/me')
      .flush({}, { status: 401, statusText: 'Non autorisé' });
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent).toContain(
      'Content de vous revoir',
    );
  });

  it('signale quand la route des périodes n’est pas encore disponible dans le backend', async () => {
    const fixture = TestBed.createComponent(Gestionnaire);
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/auth/me').flush({
      admin_id: 1,
      nom: 'Gestionnaires',
      prenom: 'Équipe',
      email: 'gestionnaire@kineline.test',
    });

    http
      .expectOne('http://localhost:3000/gestionnaire/fermetures')
      .flush({}, { status: 404, statusText: 'Introuvable' });
    http.expectOne('http://localhost:3000/gestionnaire/seances').flush([]);
    http.expectOne('http://localhost:3000/gestionnaire/clients').flush([]);
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Redémarrez le backend puis actualisez la page.',
    );
  });

  it('ouvre le tableau de bord après une authentification réussie', async () => {
    const fixture = TestBed.createComponent(Gestionnaire);
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
    http
      .expectOne('http://localhost:3000/gestionnaire/auth/me')
      .flush({}, { status: 401, statusText: 'Non autorisé' });
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    const motDePasse = page.querySelector<HTMLInputElement>('#gestionnaire-password')!;
    motDePasse.value = 'mot-de-passe-de-test';
    motDePasse.dispatchEvent(new Event('input'));
    page
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    const login = http.expectOne('http://localhost:3000/gestionnaire/auth/login');
    expect(login.request.withCredentials).toBe(true);
    expect(login.request.body.email).toBe('gestionnaire@kineline.test');
    login.flush({
      admin_id: 1,
      nom: 'Gestionnaires',
      prenom: 'Équipe',
      email: 'gestionnaire@kineline.test',
    });

    const seances = http.expectOne('http://localhost:3000/gestionnaire/seances');
    const clients = http.expectOne('http://localhost:3000/gestionnaire/clients');
    const fermetures = http.expectOne('http://localhost:3000/gestionnaire/fermetures');
    expect(seances.request.withCredentials).toBe(true);
    expect(clients.request.withCredentials).toBe(true);
    expect(fermetures.request.withCredentials).toBe(true);
    fermetures.flush([]);
    seances.flush([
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
    clients.flush([{ client_id: 7, nom: 'Client de test', email: 'client@test.be' }]);
    await fixture.whenStable();

    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([]);
    await fixture.whenStable();

    expect(page.querySelector('h1')?.textContent).toContain('Bonjour');
    expect(page.textContent).toContain('Actions rapides');
    expect(page.textContent).toContain('Client de test');
    expect(page.textContent).toContain('3 place(s) restante(s)');
    expect(page.querySelectorAll('button:disabled').length).toBeGreaterThan(0);

    const clientSelection = page.querySelector<HTMLSelectElement>('#client-a-ajouter')!;
    clientSelection.value = '7';
    clientSelection.dispatchEvent(new Event('change', { bubbles: true }));
    page
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    const ajout = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/gestionnaire/seances/42/inscriptions',
    });
    expect(ajout.request.body).toEqual({ client_id: 7 });
    expect(ajout.request.withCredentials).toBe(true);
    ajout.flush({ inscription_seance_id: 105, seances_restantes: null });
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([
      {
        inscription_seance_id: 105,
        client_id: 7,
        nom: 'Client de test',
        email: 'client@test.be',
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
        places_restantes: 2,
      },
    ]);
    await fixture.whenStable();
    expect(page.textContent).toContain('Client ajouté à la séance sans utiliser de crédit.');

    page.querySelector<HTMLButtonElement>('.withdraw-button')!.click();
    await fixture.whenStable();
    page.querySelector<HTMLButtonElement>('.button-danger')!.click();
    await fixture.whenStable();
    const retrait = http.expectOne({
      method: 'DELETE',
      url: 'http://localhost:3000/gestionnaire/inscriptions/105',
    });
    expect(retrait.request.withCredentials).toBe(true);
    retrait.flush({ seances_restantes: null });
    http.expectOne('http://localhost:3000/gestionnaire/seances/42/inscriptions').flush([]);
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
    expect(page.textContent).toContain('Client retiré de la séance.');

    const dateDebut = page.querySelector<HTMLInputElement>('#fermeture-date-debut')!;
    const dateFin = page.querySelector<HTMLInputElement>('#fermeture-date-fin')!;
    const motif = page.querySelector<HTMLInputElement>('#fermeture-motif')!;
    dateDebut.value = '2026-07-14';
    dateDebut.dispatchEvent(new Event('input', { bubbles: true }));
    dateFin.value = '2026-07-14';
    dateFin.dispatchEvent(new Event('input', { bubbles: true }));
    motif.value = 'Congés annuels';
    motif.dispatchEvent(new Event('input', { bubbles: true }));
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
});
