import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { animationsDone, collectErrors, useLocalExternals, waitForApp } from './helpers';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await useLocalExternals(page);
});

interface Item {
  id: string;
  species: string;
  at: string;
  outcome?: string;
  certainty?: string;
  length?: number;
  water?: string;
}

/** Fänge direkt in die App-Datenbank schreiben (Anlegedatum weit zurück, damit sie zählen) */
async function addCatches(page: Page, items: Item[]) {
  await page.evaluate(async (items) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('fangpunkt');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction('catches', 'readwrite');
    for (const it of items) {
      const created = '2026-01-01T08:00:00.000Z';
      tx.objectStore('catches').put({
        id: it.id,
        createdAt: created,
        updatedAt: created,
        rev: 1,
        at: it.at,
        tz: 'Europe/Berlin',
        outcome: it.outcome ?? 'caught',
        speciesId: it.species,
        speciesCertainty: it.certainty ?? 'certain',
        ...(it.length ? { lengthCm: it.length, lengthMethod: 'measured' } : {}),
        ...(it.water ? { waterSnapshot: { name: it.water } } : {}),
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, items);
}

test('FDX-1: Fischdex – Karten füllen sich mit dem ersten Fang, Filter, Details, Profilkarte, „neu“ beim nächsten Öffnen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil');
  await waitForApp(page);
  const profileCard = page.getByRole('region', { name: /^Fischdex/ });
  await expect(profileCard).toContainText(/0 von \d+/);
  await expect(profileCard).toContainText('Noch keine Art gefangen');

  await addCatches(page, [
    { id: 'd1', species: 'pike', at: '2026-05-14T10:00:00+02:00', length: 60, water: 'De Wittsee' },
    { id: 'd2', species: 'pike', at: '2026-07-01T10:00:00+02:00', length: 82 },
    { id: 'd3', species: 'perch', at: '2026-06-10T10:00:00+02:00' },
    // zählen nicht: geraten, nur Biss, andere Art
    { id: 'd4', species: 'zander', at: '2026-06-11T10:00:00+02:00', certainty: 'guess' },
    { id: 'd5', species: 'tench', at: '2026-06-12T10:00:00+02:00', outcome: 'missed_bite' },
    { id: 'd6', species: 'other', at: '2026-06-13T10:00:00+02:00' },
  ]);
  // Direkt in die Datenbank geschrieben: neu laden, damit die Ansicht es sieht
  await page.reload();
  await waitForApp(page);
  await expect(profileCard).toContainText(/2 von \d+/);
  await expect(profileCard).toContainText('Hecht');
  await expect(profileCard).toContainText('Flussbarsch');

  // Fangbuch → Reiter Fischdex
  await profileCard.getByRole('link', { name: 'Alle Arten' }).click();
  await expect(page).toHaveURL(/\/fangbuch\/fischdex$/);
  await expect(page.getByRole('navigation', { name: 'Fangbuch' }).getByRole('link', { name: 'Fischdex' })).toBeVisible();
  await expect(page.getByText('Arten gefangen')).toBeVisible();
  const grid = page.getByRole('list', { name: 'Arten' });
  await expect(grid.getByRole('button', { name: /Hecht.*Mai 2026/ })).toBeVisible();
  await expect(grid.getByRole('button', { name: /Zander.*noch offen/ })).toBeVisible();
  // beim allerersten Öffnen ist nichts neu
  await expect(grid.getByText('(neu)')).toHaveCount(0);

  // Filter
  const filter = page.getByRole('group', { name: 'Anzeigen' });
  await filter.getByRole('radio', { name: 'Gefangen' }).check();
  await expect(grid.getByRole('button')).toHaveCount(2);
  await filter.getByRole('radio', { name: 'Fehlen noch' }).check();
  await expect(grid.getByRole('button', { name: /Hecht/ })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: /Zander/ })).toBeVisible();
  await filter.getByRole('radio', { name: 'Alle' }).check();

  // Details nur für dich: erster Fang, Gewässer des ersten Fangs, Zahl, größter Fisch
  await grid.getByRole('button', { name: /Hecht/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Hecht' });
  await expect(sheet).toContainText('Esox lucius');
  await expect(sheet).toContainText('Mai 2026');
  await expect(sheet).toContainText('De Wittsee');
  await expect(sheet.getByText('Fänge', { exact: true })).toBeVisible();
  await expect(sheet).toContainText('82 cm');
  await animationsDone(sheet);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  }
  await page.keyboard.press('Escape');
  await grid.getByRole('button', { name: /Zander/ }).click();
  await expect(page.getByRole('dialog', { name: 'Zander' })).toContainText('Noch nicht gefangen.');
  await page.keyboard.press('Escape');

  // eine weitere Art; beim nächsten Öffnen ist sie neu, die anderen nicht
  await addCatches(page, [{ id: 'd7', species: 'tench', at: '2026-08-01T10:00:00+02:00' }]);
  await page.waitForTimeout(500);
  await page.goto('/fangbuch/fischdex');
  await waitForApp(page);
  await expect(grid.getByRole('button', { name: /Schleie.*\(neu\)/ })).toBeVisible();
  await expect(grid.getByRole('button', { name: /Hecht.*\(neu\)/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
