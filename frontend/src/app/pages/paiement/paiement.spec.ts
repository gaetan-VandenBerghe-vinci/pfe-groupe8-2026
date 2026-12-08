import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Paiement } from './paiement';

describe('Paiement', () => {
  beforeEach(async () => {
    window.history.replaceState(
      {
        type: 'abonnement',
        montantCentimes: 11000,
        abonnementId: 7,
        seanceId: 44,
        activite: 'aquabike',
      },
      '',
    );
    await TestBed.configureTestingModule({
      imports: [Paiement],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    window.history.replaceState({}, '', '/');
  });

  it('simule le paiement choisi et confirme l’abonnement et la réservation', async () => {
    const fixture = TestBed.createComponent(Paiement);
    fixture.detectChanges();

    fixture.nativeElement.querySelectorAll('button')[1].click();
    const requete = TestBed.inject(HttpTestingController).expectOne({
      method: 'POST',
      url: 'http://localhost:3000/abonnements/simulation',
    });
    expect(requete.request.body).toEqual({
      abonnement_id: 7,
      seance_id: 44,
      mode_paiement: 'en_ligne',
    });
    requete.flush({
      statut: 'paye',
      reservation_effectuee: true,
      code_erreur: null,
      activite: 'aquabike',
    });
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('votre abonnement est activé');
    expect(fixture.nativeElement.textContent).toContain('La séance choisie est également réservée.');
  });

  it('active un abonnement à régler sur place et confirme la réservation', async () => {
    const fixture = TestBed.createComponent(Paiement);
    fixture.detectChanges();

    fixture.nativeElement.querySelectorAll('button')[0].click();
    const requete = TestBed.inject(HttpTestingController).expectOne({
      method: 'POST',
      url: 'http://localhost:3000/abonnements/simulation',
    });
    expect(requete.request.body.mode_paiement).toBe('cash_comptoir');
    requete.flush({
      statut: 'en_attente_comptoir',
      reservation_effectuee: true,
      code_erreur: null,
      activite: 'aquabike',
    });
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Le paiement sera à régler sur place.');
    expect(fixture.nativeElement.textContent).toContain('La séance choisie est également réservée.');
  });

  it('enregistre la simulation en ligne pour une réservation invitée à l’unité', async () => {
    window.history.replaceState(
      { montantCentimes: 1700, inscriptionId: 31, jeton: 'jeton-invite' },
      '',
    );
    const fixture = TestBed.createComponent(Paiement);
    fixture.detectChanges();

    fixture.nativeElement.querySelectorAll('button')[1].click();
    const requete = TestBed.inject(HttpTestingController).expectOne({
      method: 'POST',
      url: 'http://localhost:3000/reservations/paiement/simulation',
    });
    expect(requete.request.body).toEqual({
      inscription_seance_id: 31,
      jeton: 'jeton-invite',
    });
    requete.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Paiement simulé confirmé');
  });
});
