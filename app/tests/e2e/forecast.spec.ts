import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from './fixtures';
import type { Catch } from '../../src/domain/schemas';
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { collectErrors, useLocalExternals, waitForApp } from './helpers';

test.use({ serviceWorkers: 'block' });

const HOUR = 3_600_000;
/** Mitternacht in Berlin (Sommer- oder Winterzeit) für den Tag von `ms` */
function berlinMidnight(ms: number): number {
  const day = new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  for (const off of [1, 2]) {
    const c = Date.parse(`${day}T00:00:00Z`) - off * HOUR;
    if (new Date(c).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).startsWith(`${day} 00:00`))
      return c;
  }
  throw new Error('Zeitzone');
}

/** Simulierte Forecast-API: 9 Tage ab gestern, Luftdruck fällt 0,1 hPa/h (3 h = −0,3 hPa, ohne Rundungsgrenze). Anfragen werden mitgeschrieben. */
async function fakeForecast(page: Page) {
  const requests: URL[] = [];
  let fail = false;
  await page.route('https://api.open-meteo.com/**', async (route: Route) => {
    const u = new URL(route.request().url());
    requests.push(u);
    if (fail) return route.abort();
    const start = berlinMidnight(Date.now() - 86_400_000);
    const days = Array.from({ length: 9 }, (_, i) => berlinMidnight(start + i * 86_400_000 + 12 * HOUR));
    const hours = Array.from({ length: 9 * 24 }, (_, i) => start + i * HOUR);
    await route.fulfill({
      json: {
        hourly: {
          time: hours.map((t) => t / 1000),
          pressure_msl: hours.map((_, i) => 1025 - i * 0.1),
          temperature_2m: hours.map(() => 9),
          apparent_temperature: hours.map(() => 6),
          precipitation: hours.map((_, i) => (i % 24 >= 14 && i % 24 <= 16 ? 1.2 : 0)),
          precipitation_probability: hours.map((_, i) => (i % 24 === 15 ? 70 : 10)),
          wind_speed_10m: hours.map(() => 4),
          wind_direction_10m: hours.map(() => 270),
          wind_gusts_10m: hours.map(() => 9),
          relative_humidity_2m: hours.map(() => 74),
          weather_code: hours.map(() => 3),
        },
        daily: {
          time: days.map((t) => t / 1000),
          sunrise: days.map((t) => (t + 8 * HOUR) / 1000),
          sunset: days.map((t) => (t + 18 * HOUR) / 1000),
          temperature_2m_max: days.map(() => 12),
          temperature_2m_min: days.map(() => 5),
          precipitation_sum: days.map(() => 1.5),
          precipitation_probability_max: days.map(() => 70),
          weather_code: days.map(() => 61),
        },
      },
    });
  });
  return { requests, setFail: (v: boolean) => (fail = v) };
}

async function stubGeolocation(page: Page) {
  await page.addInitScript(() => {
    const ok = (cb: PositionCallback) =>
      setTimeout(
        () =>
          cb({
            coords: { latitude: 51.32634, longitude: 6.24178, accuracy: 30 },
            timestamp: Date.now(),
          } as GeolocationPosition),
        30,
      );
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: ok,
        watchPosition: (cb: PositionCallback) => (ok(cb), 1),
        clearWatch() {},
      },
      configurable: true,
    });
  });
}

const t = '2026-10-20T15:12:00+02:00';
const wittsee: Catch = {
  id: 'fc-1',
  createdAt: t,
  updatedAt: t,
  rev: 0,
  outcome: 'caught',
  at: t,
  tz: 'Europe/Berlin',
  position: { lat: 51.31871, lng: 6.25012, source: 'gps' },
  waterId: 'osm:w1',
  waterSnapshot: { name: 'De Wittsee', place: 'Nettetal' },
};

test('FC-1: Wetter-Bereich mit Vorhersage, Luftdruck-Verlauf, Ortswahl, Zwischenspeicher', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await useLocalExternals(page);
  await stubGeolocation(page);
  const api = await fakeForecast(page);
  await page.goto('/fangbuch');
  await waitForApp(page);
  await page.evaluate(async (c) => {
    const req = indexedDB.open('fangpunkt');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    await new Promise<void>((resolve) => {
      const tx = db.transaction(['catches'], 'readwrite');
      tx.objectStore('catches').put(c);
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, wittsee);
  // Direkt in IndexedDB geschrieben: neu laden, damit Dexie den Eintrag sieht
  await page.reload();
  await waitForApp(page);

  // Über die Leiste erreichbar; Standard: eigener Standort (gerundet)
  await page
    .getByRole('navigation', { name: 'Hauptnavigation' })
    .getByRole('link', { name: 'Wetter' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Wetter' })).toBeVisible();
  const now = page.getByRole('region', { name: 'Jetzt' });
  await expect(now).toContainText('9°');
  await expect(now).toContainText('Bedeckt');
  await expect(now).toContainText('H: 12° T: 5°');
  // Kacheln darunter (Entwurf H): Luftdruck mit Trend, Wind mit Böen, Luftfeuchte
  const tiles = page.getByRole('term').first().locator('xpath=ancestor::dl');
  await expect(tiles).toContainText('Luftdruck');
  await expect(tiles).toContainText('4 m/s (W)');
  await expect(tiles).toContainText('Böen: 9 m/s');
  await expect(tiles).toContainText('74 %');
  // Niederschlag der nächsten 24 Stunden (H1)
  const rain = page.getByRole('region', { name: /Niederschlag/ });
  await expect(rain).toBeVisible();
  await expect(rain.getByRole('img', { name: /Niederschlag je Stunde\. Regen/ })).toBeVisible();
  await expect(page.getByText(/−0,3 hPa in 3 h/)).toBeVisible();
  await expect(page.getByRole('img', { name: /Luftdruck-Verlauf von/ })).toBeVisible();
  // Stundenleiste und Tagesliste wie beim iPhone-Wetter
  await expect(page.getByRole('list', { name: 'Vorhersage der nächsten 24 Stunden' })).toContainText('Jetzt');
  await expect(
    page
      .getByRole('region', { name: /-Tage-Vorhersage/ })
      .locator('ul')
      .getByRole('button'),
  ).toHaveCount(8);
  await expect(page.getByRole('button', { name: /^Heute.*Leichter Regen.*5°.*12°/ })).toBeVisible();
  await expect(page.getByText(/Quelle: Open-Meteo\.com \(CC BY 4\.0\)/)).toBeVisible();
  expect(api.requests.at(-1)?.searchParams.get('latitude')).toBe('51.326');
  expect(api.requests.at(-1)?.searchParams.get('longitude')).toBe('6.242');

  // Beißfenster: eigene Auswertung; mit 1 Eintrag keine Auswertung
  await expect(page.getByRole('heading', { name: 'Beißfenster' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Aus deinem Fangbuch' })).toContainText(
    'Zu wenige Daten (n = 1, ab 20).',
  );
  // Solunar steht nur im Tagesdetail (FC-6), nicht mehr in der Übersicht
  await expect(page.getByRole('region', { name: 'Solunar-Zeiten (Theorie)' })).toHaveCount(0);

  // Gewässer aus dem Fangbuch wählen → Vorhersage dort; Wahl bleibt
  await page.getByLabel('Ort', { exact: true }).selectOption({ label: 'De Wittsee (Nettetal)' });
  await expect.poll(() => api.requests.at(-1)?.searchParams.get('latitude')).toBe('51.319');
  await page.reload();
  await waitForApp(page);
  await expect(page.getByLabel('Ort', { exact: true })).toHaveValue(/^w:/);

  // Dienst nicht erreichbar → letzte Vorhersage mit Hinweis
  api.setFail(true);
  await page.reload();
  await waitForApp(page);
  await expect(page.getByText(/Ohne Verbindung – gezeigt wird die Vorhersage von/)).toBeVisible();
  await expect(now).toContainText('9°');

  // 390 px ohne horizontales Scrollen
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors.filter((e) => !e.includes('Failed to load resource'))).toEqual([]);
});

test('FC-2: Wetter ausgeschaltet → keine Abfrage, Hinweis mit Link', async ({ page }) => {
  await useLocalExternals(page);
  await stubGeolocation(page);
  const api = await fakeForecast(page);
  await page.goto('/mehr/einstellungen');
  await waitForApp(page);
  const off = page.getByRole('group', { name: 'Wetter am Fang' }).getByRole('radio', { name: 'Aus' });
  await off.click();
  await expect(off).toBeChecked();
  await page.goto('/wetter');
  await waitForApp(page);
  await expect(page.getByRole('link', { name: /Wetter ist ausgeschaltet/ })).toBeVisible();
  expect(api.requests).toHaveLength(0);
});

test('FC-3: Beißfenster aus dem Fangbuch – Bisse pro Angelstunde, Luftdruck, Tendenz', async ({ page }) => {
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  await page.goto('/fangbuch');
  await waitForApp(page);
  // 20 Bisse in zwei Sessions (6–8 Uhr), Wetter: 1012 hPa, fallend
  const day = (d: number) => `2026-10-0${d}`;
  const sessions = [1, 2].map((d) => ({
    id: `s${d}`,
    createdAt: t,
    updatedAt: t,
    rev: 0,
    startAt: `${day(d)}T06:00:00+02:00`,
    endAt: `${day(d)}T08:00:00+02:00`,
    tz: 'Europe/Berlin',
  }));
  const catches = Array.from({ length: 20 }, (_, i) => ({
    ...wittsee,
    id: `b${i}`,
    at: `${day((i % 2) + 1)}T06:${String(10 + i).padStart(2, '0')}:00+02:00`,
    sessionId: `s${(i % 2) + 1}`,
    weather: {
      provider: 'open-meteo',
      fetchedAt: t,
      kind: 'model',
      forHour: '2026-10-01T04:00:00.000Z',
      pressureHpa: 1012,
      pressureTrend3h: -2,
      attribution: 'Open-Meteo.com, CC BY 4.0',
    },
  }));
  await page.evaluate(
    async ({ catches, sessions }) => {
      const req = indexedDB.open('fangpunkt');
      const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
      await new Promise<void>((resolve) => {
        const tx = db.transaction(['catches', 'sessions'], 'readwrite');
        for (const c of catches) tx.objectStore('catches').put(c);
        for (const s of sessions) tx.objectStore('sessions').put(s);
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    { catches, sessions },
  );
  await page.goto('/wetter');
  await waitForApp(page);
  const own = page.getByRole('region', { name: 'Aus deinem Fangbuch' });
  await expect(own).toContainText('Ausgewertet: 20 Bisse');
  // 20 Bisse in 4 h Angelzeit → 5 pro Stunde im Fenster 6–8 Uhr
  await expect(own.getByRole('row', { name: /6–8 Uhr/ })).toContainText('5 (20 in 4 h)');
  await expect(own.getByRole('row', { name: /1005 bis unter 1015 hPa/ })).toContainText('20');
  await expect(own.getByRole('row', { name: /fallend/ })).toContainText('20');
  // Jetzt: Luftdruck aus der Vorhersage und Anteil deiner Bisse in diesem Bereich
  await expect(own).toContainText(/Luftdruck jetzt \d+ hPa/);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('CAL-1: Angelkalender – Termin eintragen, Wetter am Gewässer, bearbeiten, löschen mit Rückgängig', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await useLocalExternals(page);
  await stubGeolocation(page);
  const api = await fakeForecast(page);
  await page.goto('/fangbuch');
  await waitForApp(page);
  await page.evaluate(async (c) => {
    const req = indexedDB.open('fangpunkt');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    await new Promise<void>((resolve) => {
      const tx = db.transaction(['catches'], 'readwrite');
      tx.objectStore('catches').put(c);
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, wittsee);
  await page.goto('/wetter');
  await waitForApp(page);
  await page
    .getByRole('navigation', { name: 'Wetter-Ansicht' })
    .getByRole('link', { name: 'Angelkalender' })
    .click();
  await expect(page).toHaveURL(/\/wetter\/kalender$/);
  await expect(page.getByText('Noch keine Termine')).toBeVisible();

  // Übermorgen wählen und Termin am Wittsee eintragen
  const inTwo = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('sv-SE', {
    timeZone: 'Europe/Berlin',
  });
  const dayName = new Date(`${inTwo}T12:00:00Z`).toLocaleDateString('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  if (inTwo.slice(0, 7) !== new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 7))
    await page.getByRole('button', { name: 'Nächster Monat' }).click();
  await page.getByRole('button', { name: new RegExp(`^${dayName}(,|$)`) }).click();
  // Tagesblatt (Entwurf E): Beißprognose, Sonne, Mond; Tage sind nach der Prognose eingefärbt
  const dayDialog = page.getByRole('dialog', { name: /\d{4}$/ });
  await expect(dayDialog.getByText('Mond')).toBeVisible();
  await expect(dayDialog.getByText('Sonne')).toBeVisible();
  await expect(dayDialog).toContainText(/günstig|mittel|schwierig/);
  await expect(page.getByRole('list', { name: 'Farbe = Beißprognose' })).toBeVisible();
  await dayDialog.getByRole('button', { name: 'Termin eintragen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Neuer Angeltermin' });
  await expect(sheet.getByLabel('Tag')).toHaveValue(inTwo);
  await sheet.getByLabel('Von').fill('06:00');
  await sheet.getByLabel('Bis').fill('05:00');
  await sheet.getByLabel('Gewässer').selectOption({ label: 'De Wittsee (Nettetal)' });
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet.getByText('Das Ende liegt vor dem Beginn.')).toBeVisible();
  await sheet.getByLabel('Bis').fill('10:00');
  await sheet.getByLabel('Titel (optional)').fill('Hecht vom Ufer');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet).toBeHidden();

  // Tag ist markiert; Termin mit Wetter (Vorhersage am Wittsee) und Solunar-Hinweis
  await expect(page.getByRole('button', { name: `${dayName}, 1 Termin` })).toBeVisible();
  const upcoming = page.getByRole('region', { name: 'Nächste Termine' });
  const card = upcoming.getByRole('listitem').filter({ hasText: 'Hecht vom Ufer' });
  await expect(card).toContainText('06:00–10:00 Uhr');
  await expect(card).toContainText('De Wittsee (Nettetal)');
  await expect(card).toContainText('Leichter Regen · 5–12 °C · 1,5 mm');
  await expect(card).toContainText('Solunar-Hauptzeiten (Theorie)');
  await expect.poll(() => api.requests.some((u) => u.searchParams.get('latitude') === '51.319')).toBe(true);

  // Bearbeiten: Titel ändern
  await card.getByRole('button', { name: /Bearbeiten/ }).click();
  const edit = page.getByRole('dialog', { name: 'Termin bearbeiten' });
  await expect(edit.getByLabel('Gewässer')).toHaveValue(/^w:/);
  await edit.getByLabel('Titel (optional)').fill('Zander am Abend');
  await edit.getByRole('button', { name: 'Speichern' }).click();
  await expect(upcoming).toContainText('Zander am Abend');

  // Löschen und rückgängig
  await upcoming.getByRole('button', { name: /Löschen/ }).click();
  await expect(page.getByText('Termin gelöscht.')).toBeVisible();
  await expect(page.getByText('Noch keine Termine')).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(upcoming).toContainText('Zander am Abend');

  // Termin in drei Wochen: Wetter erst später
  await page.getByRole('button', { name: 'Termin eintragen' }).click();
  const far = new Date(Date.now() + 21 * 86_400_000).toLocaleDateString('sv-SE', {
    timeZone: 'Europe/Berlin',
  });
  const s2 = page.getByRole('dialog', { name: 'Neuer Angeltermin' });
  await s2.getByLabel('Tag').fill(far);
  await s2.getByLabel('Gewässer').selectOption({ label: 'De Wittsee (Nettetal)' });
  await s2.getByRole('button', { name: 'Speichern' }).click();
  await expect(upcoming.getByText(/Wetter ab .* \(10 Tage im Voraus\)\./)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors.filter((e) => !e.includes('Failed to load resource'))).toEqual([]);
});

test('CAL-2: Angelkalender – Ansicht Monat/Woche/Tag, blättern, „Heute“ springt zurück', async ({ page }) => {
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  await page.goto('/wetter/kalender');
  await waitForApp(page);
  const berlin = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const today = berlin(Date.now());
  const longDay = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  const title = page.locator('#cal-title');
  const view = page.getByRole('group', { name: 'Ansicht' });

  // Monat (Standard)
  await expect(view.getByRole('radio', { name: 'Monat' })).toBeChecked();
  await expect(page.getByRole('button', { name: /, / }).first()).toBeVisible();

  // Woche: Kalenderwoche im Titel, nur eine Zeile Tage
  await view.getByRole('radio', { name: 'Woche' }).check();
  await expect(title).toContainText(/^KW \d+ · /);
  await expect(page.locator('table tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect(page.locator('button[aria-current="date"]')).toHaveCount(0);

  // „Heute“ springt zurück
  await page.getByRole('button', { name: 'Zum heutigen Tag springen' }).click();
  await expect(page.locator('button[aria-current="date"]')).toHaveCount(1);

  // Tag: Titel ist der Tag, blättern um einen Tag
  await view.getByRole('radio', { name: 'Tag' }).check();
  await expect(title).toHaveText(longDay(today));
  await expect(page.locator('table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nächster Tag' }).click();
  await expect(title).toHaveText(longDay(berlin(Date.now() + 86_400_000)));
  await page.getByRole('button', { name: 'Zum heutigen Tag springen' }).click();
  await expect(title).toHaveText(longDay(today));

  // Ansicht bleibt nach dem Neuladen
  await page.reload();
  await waitForApp(page);
  await expect(view.getByRole('radio', { name: 'Tag' })).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('ALERT-1: Amtliche Warnungen auf der Wetter-Seite und am Angeltermin; ohne Warnung ein klarer Hinweis', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const requests: URL[] = [];
  let withAlerts = true;
  await page.route('https://api.brightsky.dev/**', (route: Route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill({
      json: {
        alerts: withAlerts
          ? [
              {
                id: 1,
                alert_id: 'a1',
                status: 'actual',
                response_type: 'prepare',
                severity: 'minor',
                event_de: 'WINDBÖEN',
                headline_de: 'Amtliche WARNUNG vor WINDBÖEN',
                description_de: 'Es treten Windböen auf.',
                onset: iso(now - HOUR),
                expires: iso(now + 5 * HOUR),
              },
              {
                id: 2,
                alert_id: 'a2',
                status: 'actual',
                response_type: 'prepare',
                severity: 'severe',
                event_de: 'SCHWERES GEWITTER',
                headline_de: 'Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER',
                description_de: 'Es treten schwere Gewitter auf.',
                instruction_de: 'Halten Sie sich nicht im Freien auf.',
                onset: iso(now + 2 * 86_400_000 - 2 * HOUR),
                expires: iso(now + 2 * 86_400_000 + 2 * HOUR),
              },
              {
                id: 3,
                alert_id: 'old',
                status: 'actual',
                response_type: 'prepare',
                severity: 'extreme',
                event_de: 'ALT',
                headline_de: 'Abgelaufene Warnung',
                onset: iso(now - 10 * HOUR),
                expires: iso(now - 5 * HOUR),
              },
            ]
          : [],
        location: { name: 'Stadt Nettetal' },
      },
    });
  });
  await page.goto('/wetter');
  await waitForApp(page);
  const box = page.getByRole('region', { name: /Amtliche Warnungen/ });
  await expect(box).toContainText('für Stadt Nettetal');
  // höchste Stufe zuerst, abgelaufene nicht
  await expect(box.getByRole('listitem').first()).toContainText('Stufe 3 · Amtliche Unwetterwarnung');
  await expect(box.getByRole('listitem')).toHaveCount(2);
  await expect(box).not.toContainText('Abgelaufene Warnung');
  await box.getByText('Details und Hinweise').first().click();
  await expect(box).toContainText('Halten Sie sich nicht im Freien auf.');
  await expect(box).toContainText('Deutscher Wetterdienst (CC BY 4.0)');
  // nur gerundete Position
  expect(requests.at(-1)?.searchParams.get('lat')).toBe('51.326');
  expect(requests.at(-1)?.searchParams.get('lon')).toBe('6.242');

  // Termin übermorgen am Standort-Gewässer → Warnung am Termin
  await page.evaluate(async (c) => {
    const req = indexedDB.open('fangpunkt');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    await new Promise<void>((resolve) => {
      const tx = db.transaction(['catches'], 'readwrite');
      tx.objectStore('catches').put(c);
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, wittsee);
  await page.goto('/wetter/kalender');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Termin eintragen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Neuer Angeltermin' });
  await sheet
    .getByLabel('Tag')
    .fill(new Date(now + 2 * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }));
  await sheet.getByLabel('Gewässer').selectOption({ label: 'De Wittsee (Nettetal)' });
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  const card = page.getByRole('region', { name: 'Nächste Termine' }).getByRole('listitem').first();
  await expect(card).toContainText('Amtliche Warnung für diesen Tag:');
  await expect(card).toContainText('Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER');

  // Keine Warnungen → klarer Hinweis
  withAlerts = false;
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage))
      if (k.startsWith('fangpunkt.alerts:')) localStorage.removeItem(k);
  });
  await page.goto('/wetter');
  await waitForApp(page);
  await expect(page.getByText('Keine amtlichen Warnungen für Stadt Nettetal.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors.filter((e) => !e.includes('Failed to load resource'))).toEqual([]);
});

test('CAL-3: Termin als Kalenderdatei (.ics) für den Handy-Kalender', async ({ page }) => {
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  await page.goto('/wetter/kalender');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Termin eintragen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Neuer Angeltermin' });
  const day = new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('sv-SE', {
    timeZone: 'Europe/Berlin',
  });
  await sheet.getByLabel('Tag').fill(day);
  await sheet.getByLabel('Von').fill('06:00');
  await sheet.getByLabel('Titel (optional)').fill('Hecht, Zander');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet).toBeHidden();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: /in den Kalender des Handys übernehmen/ })
      .first()
      .click(),
  ]);
  expect(download.suggestedFilename()).toBe(`angeltermin-${day}.ics`);
  const path = await download.path();
  const text = (await import('node:fs')).readFileSync(path, 'utf8');
  expect(text).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
  expect(text).toContain('SUMMARY:Hecht\\, Zander');
  expect(text).toContain(`DTSTART:${day.replaceAll('-', '')}T`);
  expect(text).toContain('TRIGGER:-PT60M');
  expect(text.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
});

test('GAUGE-1: Pegel in der Nähe mit Wasserstand, Tendenz, Wassertemperatur; ohne Pegel in der Nähe ein ehrlicher Hinweis', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  const now = Date.now();
  let near = true;
  const requests: URL[] = [];
  // Teststation 2 km vom (gerundeten) Standort; zweite Station weit weg
  await page.route('https://www.pegelonline.wsv.de/**', (route: Route) => {
    const u = new URL(route.request().url());
    requests.push(u);
    if (u.pathname.endsWith('/W/measurements.json'))
      return route.fulfill({
        json: [
          { timestamp: new Date(now - 24 * HOUR).toISOString(), value: 140 },
          { timestamp: new Date(now - 12 * HOUR).toISOString(), value: 146 },
          { timestamp: new Date(now).toISOString(), value: 152 },
        ],
      });
    const ts = (v: number, kind: string, unit: string, extra = {}) => ({
      shortname: kind,
      unit,
      currentMeasurement: { timestamp: new Date(now).toISOString(), value: v, ...extra },
    });
    return route.fulfill({
      json: [
        ...(near
          ? [
              {
                uuid: 'test-nah',
                longname: 'TESTPEGEL NAH',
                latitude: 51.3263 + 0.018,
                longitude: 6.2418,
                water: { longname: 'TESTFLUSS' },
                timeseries: [
                  ts(152, 'W', 'cm', { stateMnwMhw: 'normal' }),
                  ts(12.4, 'WT', '°C'),
                  ts(31, 'Q', 'm³/s'),
                ],
              },
            ]
          : []),
        {
          uuid: 'test-fern',
          longname: 'TESTPEGEL FERN',
          latitude: 51.66,
          longitude: 6.24,
          water: { longname: 'FERNER FLUSS' },
          timeseries: [ts(300, 'W', 'cm')],
        },
      ],
    });
  });
  await page.goto('/wetter');
  await waitForApp(page);
  const box = page.getByRole('region', { name: 'Pegel in der Nähe' });
  await expect(box).toContainText('Testpegel Nah · Testfluss · 2 km entfernt');
  await expect(box).toContainText('152 cm · +12 cm in 24 h');
  await expect(box).toContainText('normal (zwischen mittlerem Niedrig- und Hochwasser)');
  await expect(box).toContainText('keine Wassertiefe');
  await expect(box).toContainText('12,4 °C');
  await expect(box).toContainText('31 m³/s');
  await expect(box).toContainText('PEGELONLINE');
  // Keine Position in den Anfragen
  for (const u of requests) expect(u.search).not.toMatch(/51\.|6\.2|lat|lon/);

  // Kein Pegel in der Nähe → ehrlicher Hinweis mit nächstem Pegel
  near = false;
  await page.evaluate(() => localStorage.removeItem('fangpunkt.gauges'));
  await page.reload();
  await waitForApp(page);
  await expect(box).toContainText('Kein Pegel im Umkreis von 15 km.');
  await expect(box).toContainText(/Nächster Pegel: Testpegel Fern \(Ferner Fluss\), 37 km entfernt\./);
  await expect(box).toContainText('Pegel der Bundeswasserstraßen');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors.filter((e) => !e.includes('Failed to load resource'))).toEqual([]);
});

test('GAUGE-2: Landespegel NRW aus der Tagesdatei, nur wenn der Ort in NRW liegt', async ({ page }) => {
  const errors = collectErrors(page);
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  // Landesgrenzen: Standort (51,33 / 6,24) liegt in einer NRW-Box
  const manifest = JSON.parse(
    readFileSync(new URL('../fixtures/water/water-manifest.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>;
  await page.route('**/data/water/water-manifest.json', (r) =>
    r.fulfill({ json: { ...manifest, states: 'states.json' } }),
  );
  const ring = [
    [5.8, 50.3],
    [9.5, 50.3],
    [9.5, 52.6],
    [5.8, 52.6],
    [5.8, 50.3],
  ];
  await page.route('**/data/water/states.json', (r) =>
    r.fulfill({
      json: {
        format: 'fangpunkt-states',
        formatVersion: 1,
        dataDate: '2026-10-22T00:00:00Z',
        toleranceM: 50,
        marginM: 150,
        states: [{ code: 'NW', bbox: [5.8, 50.3, 9.5, 52.6], polygons: [[ring]] }],
      },
    }),
  );
  // Tagesdatei: Landespegel 1 km vom Standort, Messwerte 24 h
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const stations = [
    'station_latitude;station_longitude;station_name;station_no;catchment_no;catchment_name;LANUV_Info_1;LANUV_Info_2;LANUV_Info_3;LANUV_MNW;LANUV_MW;LANUV_MHW;station_carteasting;station_cartnorthing;CATCHMENT_SIZE;DIST_TO_CONFL',
    '51.3353;6.2418;Test_Landespegel;123;286;Testeinzugsgebiet;;;;4.0;11.0;42.0;;;93.51 km²;18.03 km',
  ].join('\r\n');
  const values = [
    'station_no;time;value(cm)',
    `123;${iso(now - 30 * HOUR)};8.00`,
    `123;${iso(now - 28 * HOUR)};8.50`,
    `123;${iso(now - 4 * HOUR)};9.10`,
  ].join('\n');
  const zip = Buffer.from(zipSync({ 'messwerte.txt': strToU8(values) }));
  const hygon: URL[] = [];
  await page.route('https://www.opengeodata.nrw.de/**', (route: Route) => {
    const u = new URL(route.request().url());
    hygon.push(u);
    if (u.pathname.endsWith('.txt')) return route.fulfill({ body: stations, contentType: 'text/plain' });
    return route.fulfill({ body: zip, contentType: 'application/zip' });
  });
  await page.goto('/wetter');
  await waitForApp(page);
  const box = page.getByRole('region', { name: 'Pegel in der Nähe' });
  await expect(box).toContainText('Test Landespegel · Testeinzugsgebiet · 1 km entfernt');
  await expect(box).toContainText('9,1 cm · +0,6 cm in 24 h');
  await expect(box).toContainText('normal');
  await expect(box).toContainText('Tagesdatei des Landes');
  await expect(box).toContainText('LANUK');
  for (const u of hygon) expect(u.search).toBe('');

  // Außerhalb von NRW (keine Landesgrenzen-Treffer): Landesdaten werden nicht geladen
  await page.route('**/data/water/states.json', (r) =>
    r.fulfill({
      json: {
        format: 'fangpunkt-states',
        formatVersion: 1,
        dataDate: '2026-10-22T00:00:00Z',
        toleranceM: 50,
        marginM: 150,
        states: [{ code: 'BY', bbox: [5.8, 50.3, 9.5, 52.6], polygons: [[ring]] }],
      },
    }),
  );
  hygon.length = 0;
  await page.evaluate(() => localStorage.removeItem('fangpunkt.gaugesNrw'));
  await page.reload();
  await waitForApp(page);
  await expect(box).toContainText('Kein Pegel im Umkreis von 15 km.');
  expect(hygon).toHaveLength(0);
  expect(errors.filter((e) => !e.includes('Failed to load resource'))).toEqual([]);
});

test('FC-6: Tag antippen öffnet die Wetterlage – Datumsleiste, Temperatur tatsächlich/gefühlt, Regen, Wind, Luftdruck', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await useLocalExternals(page);
  await stubGeolocation(page);
  await fakeForecast(page);
  await page.goto('/wetter');
  await waitForApp(page);
  // 10-Tage-Liste: Einordnung je Tag als Wort (nicht nur Farbe)
  await expect(page.getByRole('button', { name: /^Heute/ })).toContainText(/günstig|mittel|schwierig/);
  await page.getByRole('button', { name: /^Heute/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Wetterlage' });
  await expect(sheet).toBeVisible();
  const strip = sheet.getByRole('group', { name: 'Tag wählen' });
  await expect(strip.getByRole('button')).toHaveCount(8);
  await expect(strip.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByText('H: 12° T: 5°')).toBeVisible();
  await expect(sheet.getByRole('img', { name: /^Temperatur am .*: 9° bis 9°/ })).toBeVisible();
  // das Fenster fährt von unten herein: erst klicken, wenn es ganz da ist (sonst gelegentlich „outside of the viewport“)
  await expect(sheet.getByRole('heading', { name: 'Temperatur', exact: true })).toBeInViewport();
  const feels = sheet.getByRole('radio', { name: 'Gefühlt' });
  await feels.scrollIntoViewIfNeeded();
  await feels.check({ force: true });
  await expect(sheet.getByRole('radio', { name: 'Gefühlt' })).toBeChecked();
  await expect(sheet.getByRole('img', { name: /^Temperatur \(Gefühlt\) am .*: 6° bis 6°/ })).toBeVisible();
  await expect(sheet.getByText('Wahrscheinlichkeit heute: 70 %')).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Wind' })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Luftdruck' })).toBeVisible();
  await expect(sheet.getByText(/Aufgang 08:00 Uhr · Untergang 18:00 Uhr/)).toBeVisible();
  // Beißprognose: Einordnung mit Gründen aus den Wetterdaten, Dämmerung, Hinweis „keine Fanggarantie“
  await expect(sheet.getByRole('heading', { name: 'Beißprognose' })).toBeVisible();
  await expect(sheet.getByText(/Luftdruck fällt leicht \(−2,\d hPa\)/)).toBeVisible();
  await expect(sheet.getByText('Mäßiger Wind (4 m/s)')).toBeVisible();
  await expect(sheet.getByText(/Dämmerung, oft eine gute Zeit: 07:00–09:00 · 17:00–19:00/)).toBeVisible();
  await expect(sheet.getByText(/Punkte · Faustregel/)).toBeVisible();
  // Solunar-Zeiten des Tages (offline berechnet) mit Theorie-Hinweis
  await expect(sheet.getByRole('heading', { name: 'Solunar-Zeiten (Theorie)' })).toBeVisible();
  await expect(sheet.getByText(/% beleuchtet/)).toBeVisible();
  await expect(sheet.getByText(/Hauptzeit · Mond (oben|unten)/).first()).toBeVisible();
  await expect(sheet.getByText(/wissenschaftlich nicht belegt/)).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => v.id),
  ).toEqual([]);

  // anderer Tag über die Datumsleiste
  await strip.getByRole('button').nth(2).click();
  await expect(strip.getByRole('button').nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByText(/Wahrscheinlichkeit an diesem Tag: 70 %/)).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(
    (await new AxeBuilder({ page }).analyze()).violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => v.id),
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

const KOELN = {
  id: 2886242,
  name: 'Köln',
  latitude: 50.93333,
  longitude: 6.95,
  country_code: 'DE',
  admin1: 'Nordrhein-Westfalen',
  admin2: 'Regierungsbezirk Köln',
};

test('GEO-1: Ort im Wetter-Bereich suchen – Vorhersage für den Treffer, Ort bleibt gemerkt, nur der Suchbegriff geht raus', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await useLocalExternals(page);
  await stubGeolocation(page);
  const api = await fakeForecast(page);
  const searches: URL[] = [];
  let down = false;
  await page.route('https://geocoding-api.open-meteo.com/**', (route) => {
    const u = new URL(route.request().url());
    searches.push(u);
    if (down) return route.abort();
    const name = u.searchParams.get('name') ?? '';
    return route.fulfill({ json: name.startsWith('Kö') ? { results: [KOELN] } : {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/wetter');
  await waitForApp(page);
  await expect(page.getByRole('region', { name: 'Jetzt' })).toContainText('9°');

  // Suche öffnen; ein Zeichen reicht noch nicht für einen Abruf
  await page.getByRole('button', { name: 'Ort suchen' }).click();
  const box = page.getByRole('searchbox', { name: 'Ort in Deutschland' });
  await expect(box).toBeFocused();
  await box.fill('K');
  await page.waitForTimeout(600);
  expect(searches).toHaveLength(0);

  // Kein Treffer
  await box.fill('Nirgendwo');
  await expect(page.getByText('Kein Ort gefunden.')).toBeVisible();

  // Treffer wählen: Vorhersage kommt für Köln (gerundete Koordinaten), Auswahl zeigt den Ort
  await box.fill('Köln');
  await page.getByRole('button', { name: /^Köln\s*Nordrhein-Westfalen$/ }).click();
  await expect(page.getByRole('searchbox')).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Ort' })).toHaveValue('s:2886242');
  await expect.poll(() => api.requests.some((u) => u.searchParams.get('latitude') === '50.933')).toBe(true);
  await expect(page.getByRole('region', { name: 'Jetzt' })).toContainText('9°');
  // Gesendet wurde nur der Suchbegriff – keine Position
  for (const u of searches) {
    expect([...u.searchParams.keys()].sort()).toEqual(['count', 'countryCode', 'format', 'language', 'name']);
  }

  // Bleibt nach dem Neuladen gewählt und steht in der Liste
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('combobox', { name: 'Ort' })).toHaveValue('s:2886242');
  await expect(
    page.getByRole('combobox', { name: 'Ort' }).getByRole('option', { name: 'Köln (Nordrhein-Westfalen)' }),
  ).toHaveCount(1);

  // Ohne Verbindung zum Suchdienst: Hinweis statt Absturz
  down = true;
  await page.getByRole('button', { name: 'Ort suchen' }).click();
  await page.getByRole('searchbox', { name: 'Ort in Deutschland' }).fill('Hamburg');
  await expect(page.getByRole('status').filter({ hasText: /Suche/ })).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(errors.filter((e) => !/geocoding|Failed to load resource|ERR_FAILED/.test(e))).toEqual([]);
});
