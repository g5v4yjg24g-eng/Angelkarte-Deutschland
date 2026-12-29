import { expect, test, type Page } from './fixtures';
import { collectErrors, useLocalExternals, waitForApp } from './helpers';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await useLocalExternals(page);
});

/** Bunter JPEG-Verlauf (1200 × 900), damit Farbänderungen sichtbar sind */
async function jpeg(page: Page) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 900;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('kein Canvas');
    const g = ctx.createLinearGradient(0, 0, 1200, 0);
    g.addColorStop(0, '#c0392b');
    g.addColorStop(1, '#2980b9');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1200, 900);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()));
  });
  return { name: 'verlauf.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) };
}

/** Farbe in der Mitte der Vorschau */
const centerPixel = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('dialog[aria-label="Foto bearbeiten"] canvas');
    const ctx = c?.getContext('2d');
    if (!c || !ctx) throw new Error('keine Vorschau');
    return [...ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data];
  });
const canvasSize = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('dialog[aria-label="Foto bearbeiten"] canvas');
    return { w: c?.width ?? 0, h: c?.height ?? 0 };
  });

test('PED-1: Foto im Beitrag bearbeiten – zuschneiden, zentrieren, drehen, anpassen, Filter; das Ergebnis wird gespeichert', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await page.getByRole('button', { name: 'Foto 1 bearbeiten' }).first().click();
  const editor = page.getByRole('dialog', { name: 'Foto bearbeiten' });
  await expect(editor).toBeVisible();
  await expect(editor.locator('canvas')).toBeVisible();

  // Voreinstellung: 4:5 wie im Feed
  await expect.poll(async () => (await canvasSize(page)).w / (await canvasSize(page)).h).toBeCloseTo(0.8, 1);
  // Zuschneiden: 1:1
  await editor.getByRole('button', { name: '1:1' }).click();
  await expect.poll(async () => (await canvasSize(page)).w === (await canvasSize(page)).h).toBe(true);
  await expect(editor.getByRole('button', { name: '1:1' })).toHaveAttribute('aria-pressed', 'true');

  // Ausschnitt: zoomen und wieder zentrieren
  await editor.getByRole('button', { name: 'Ausschnitt' }).click();
  await editor.getByRole('slider', { name: 'Zoom' }).fill('2');
  await editor.getByRole('button', { name: 'Zentrieren' }).click();

  // Drehen
  await editor.getByRole('button', { name: 'Drehen' }).click();
  await editor.getByRole('button', { name: '90° rechts' }).click();
  await editor.getByRole('slider', { name: 'Gerade ausrichten' }).fill('5');

  // Anpassen: Helligkeit
  await editor.getByRole('button', { name: 'Anpassen' }).click();
  const before = await centerPixel(page);
  await editor.getByRole('slider', { name: 'Helligkeit' }).fill('80');
  await expect.poll(async () => (await centerPixel(page))[0]).toBeGreaterThan(before[0] ?? 0);

  // Filter S/W: Mitte wird grau
  await editor.getByRole('button', { name: 'Filter' }).click();
  await editor.getByRole('button', { name: 'S/W' }).click();
  await expect
    .poll(async () => {
      const [r, g, b] = await centerPixel(page);
      return r === g && g === b;
    })
    .toBe(true);

  await editor.getByRole('button', { name: 'Fertig' }).click();
  await expect(editor).toHaveCount(0);

  // Bearbeitung ist gemerkt: erneut öffnen zeigt 1:1 und den S/W-Filter
  await page.getByRole('button', { name: 'Foto 1 bearbeiten' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Foto bearbeiten' }).getByRole('button', { name: '1:1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('dialog', { name: 'Foto bearbeiten' }).getByRole('button', { name: 'Schließen ohne Übernehmen' }).click();

  await page.getByRole('button', { name: 'Posten' }).click();
  await expect(page).toHaveURL(/\/profil$/);
  // gespeichertes Beitragsfoto ist quadratisch (1:1)
  const size = await page.evaluate(async () => {
    const req = indexedDB.open('fangpunkt');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    const rows = await new Promise<{ ownerType: string; width: number; height: number }[]>((resolve) => {
      const r = db.transaction('photos').objectStore('photos').getAll();
      r.onsuccess = () => resolve(r.result as never);
    });
    db.close();
    return rows.filter((p) => p.ownerType === 'post').map((p) => [p.width, p.height]);
  });
  expect(size).toHaveLength(1);
  expect(size[0]?.[0]).toBe(size[0]?.[1]);
  expect(errors).toEqual([]);
});

test('PED-2: Abbrechen lässt das Foto unverändert; Zurücksetzen stellt die Voreinstellung her', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await page.getByRole('button', { name: 'Foto 1 bearbeiten' }).first().click();
  const editor = page.getByRole('dialog', { name: 'Foto bearbeiten' });
  await editor.getByRole('button', { name: '16:9' }).click();
  await expect.poll(async () => (await canvasSize(page)).w > (await canvasSize(page)).h).toBe(true);
  await editor.getByRole('button', { name: 'Zurücksetzen' }).click();
  await expect.poll(async () => (await canvasSize(page)).w < (await canvasSize(page)).h).toBe(true);
  await editor.getByRole('button', { name: 'Schließen ohne Übernehmen' }).click();
  await expect(editor).toHaveCount(0);
  await page.getByRole('button', { name: 'Foto 1 bearbeiten' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Foto bearbeiten' }).getByRole('button', { name: '4:5 Feed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
