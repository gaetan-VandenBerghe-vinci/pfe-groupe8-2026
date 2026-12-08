export interface FormuleAffichee {
  cle: string;
  libelle: string;
  prix: string;
  nombreSeance: number;
  dureeJours: number;
}

export interface SectionForfait {
  code: string;
  titre: string;
  lienSeances: string | null;
  formules: FormuleAffichee[];
}

export const SECTIONS_FORFAITS: SectionForfait[] = [
  {
    code: 'aquabike',
    titre: 'AQUABIKE',
    lienSeances: '/seances/aquabike',
    formules: [
      { cle: 'aquabike-1', libelle: '1 séance', prix: '17 €', nombreSeance: 1, dureeJours: 1 },
      {
        cle: 'aquabike-10-15s',
        libelle: 'Abonnement 10 séances valable 15 semaines',
        prix: '140 €',
        nombreSeance: 10,
        dureeJours: 105,
      },
      {
        cle: 'aquabike-10-6s',
        libelle: 'Abonnement 10 séances valable 6 semaines',
        prix: '110 €',
        nombreSeance: 10,
        dureeJours: 42,
      },
      {
        cle: 'aquabike-20-25s',
        libelle: 'Abonnement 20 séances valable 25 semaines',
        prix: '260 €',
        nombreSeance: 20,
        dureeJours: 175,
      },
      {
        cle: 'aquabike-40-1an',
        libelle: 'Abonnement 40 séances valable 1 an',
        prix: '440 €',
        nombreSeance: 40,
        dureeJours: 365,
      },
    ],
  },
  {
    code: 'aquapower',
    titre: 'AQUAPOWER',
    lienSeances: '/seances/aquapower',
    formules: [
      { cle: 'aquapower-1', libelle: '1 séance', prix: '14 €', nombreSeance: 1, dureeJours: 1 },
      {
        cle: 'aquapower-10-15s',
        libelle: 'Abonnement 10 séances valable 15 semaines',
        prix: '120 €',
        nombreSeance: 10,
        dureeJours: 105,
      },
      {
        cle: 'aquapower-10-6s',
        libelle: 'Abonnement 10 séances valable 6 semaines',
        prix: '105 €',
        nombreSeance: 10,
        dureeJours: 42,
      },
      {
        cle: 'aquapower-20-25s',
        libelle: 'Abonnement 20 séances valable 25 semaines',
        prix: '230 €',
        nombreSeance: 20,
        dureeJours: 175,
      },
      {
        cle: 'aquapower-40-1an',
        libelle: 'Abonnement 40 séances valable 1 an',
        prix: '430 €',
        nombreSeance: 40,
        dureeJours: 365,
      },
    ],
  },
  {
    code: 'aquagym',
    titre: 'AQUAGYM',
    lienSeances: '/seances/aquagym',
    formules: [
      { cle: 'aquagym-1', libelle: '1 séance', prix: '13 €', nombreSeance: 1, dureeJours: 1 },
      {
        cle: 'aquagym-10-15s',
        libelle: 'Abonnement 10 séances valable 15 semaines',
        prix: '105 €',
        nombreSeance: 10,
        dureeJours: 105,
      },
      {
        cle: 'aquagym-20-25s',
        libelle: 'Abonnement 20 séances valable 25 semaines',
        prix: '200 €',
        nombreSeance: 20,
        dureeJours: 175,
      },
      {
        cle: 'aquagym-40-1an',
        libelle: 'Abonnement 40 séances valable 1 an',
        prix: '380 €',
        nombreSeance: 40,
        dureeJours: 365,
      },
    ],
  },
  {
    code: 'combine-5-5',
    titre: '5 AQUABIKE + 5 AQUAPOWER',
    lienSeances: null,
    formules: [
      {
        cle: 'combine-10-15s',
        libelle: 'Abonnement 10 séances valable 15 semaines',
        prix: '130 €',
        nombreSeance: 10,
        dureeJours: 105,
      },
      {
        cle: 'combine-10-6s',
        libelle: 'Abonnement 10 séances valable 6 semaines',
        prix: '107,50 €',
        nombreSeance: 10,
        dureeJours: 42,
      },
      {
        cle: 'combine-20-25s',
        libelle: 'Abonnement 20 séances valable 25 semaines',
        prix: '245 €',
        nombreSeance: 20,
        dureeJours: 175,
      },
    ],
  },
];
