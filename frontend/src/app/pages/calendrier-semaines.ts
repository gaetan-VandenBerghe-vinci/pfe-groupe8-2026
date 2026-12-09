const horlogeBruxelles = new Intl.DateTimeFormat('fr-BE', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function maintenantABruxelles() {
  const parties = Object.fromEntries(
    horlogeBruxelles.formatToParts(new Date()).map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parties['year']}-${parties['month']}-${parties['day']}`,
    heure: `${parties['hour']}:${parties['minute']}`,
  };
}

function lundiDeLaSemaine(dateIso: string): Date {
  const lundi = new Date(`${dateIso}T00:00:00Z`);
  lundi.setUTCDate(lundi.getUTCDate() - ((lundi.getUTCDay() + 6) % 7));
  return lundi;
}

export function decalagePourDate(dateIso: string, aujourdhui: string): number {
  const ecart = lundiDeLaSemaine(dateIso).getTime() - lundiDeLaSemaine(aujourdhui).getTime();
  return Math.max(0, ecart / 604_800_000);
}

export function construireSemaine(aujourdhui: string, decalage: number) {
  const lundi = lundiDeLaSemaine(aujourdhui);
  lundi.setUTCDate(lundi.getUTCDate() + decalage * 7);
  const dimanche = new Date(lundi);
  dimanche.setUTCDate(dimanche.getUTCDate() + 6);

  return {
    du: lundi.toISOString().slice(0, 10),
    au: dimanche.toISOString().slice(0, 10),
    jours: Array.from({ length: 7 }, (_, index) => {
      const jour = new Date(lundi);
      jour.setUTCDate(jour.getUTCDate() + index);
      const date = jour.toISOString().slice(0, 10);
      return {
        date,
        numero: jour.getUTCDate(),
        aujourdhui: date === aujourdhui,
      };
    }),
  };
}

export function localiserSemaine(semaine: ReturnType<typeof construireSemaine>, locale: string) {
  const dates = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const jours = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'long' });
  const dateUtc = (date: string) => new Date(date + 'T00:00:00Z');
  return {
    ...semaine,
    libelle: dates.formatRange(dateUtc(semaine.du), dateUtc(semaine.au)),
    jours: semaine.jours.map((jour) => ({ ...jour, libelle: jours.format(dateUtc(jour.date)) })),
  };
}

export function dateLocaleVersIso(dateLocale: string): string | null {
  const correspondance = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateLocale.trim());
  if (!correspondance) return null;

  const [, jour, mois, annee] = correspondance;
  const date = new Date(Date.UTC(Number(annee), Number(mois) - 1, Number(jour)));
  if (
    date.getUTCFullYear() !== Number(annee) ||
    date.getUTCMonth() !== Number(mois) - 1 ||
    date.getUTCDate() !== Number(jour)
  ) {
    return null;
  }

  return `${annee}-${mois}-${jour}`;
}
