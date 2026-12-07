import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PaiementRetour } from './paiement-retour';

describe('PaiementRetour', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PaiementRetour],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({ commande_id: '15' }),
            },
          },
        },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('confirme le paiement et la réservation après le retour de Mollie', async () => {
    const fixture = TestBed.createComponent(PaiementRetour);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 10));

    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/abonnements/paiements/15')
      .flush({
        statut: 'paye',
        reservation_effectuee: true,
        code_erreur: null,
        activite: 'aquabike',
      });
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Votre paiement est confirmé');
    expect(fixture.nativeElement.textContent).toContain('La séance choisie est également réservée.');
  });
});
