import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { collectErrors, useLocalExternals, waitForApp } from './helpers';

// Kamera mit künstlichem Gerät: Die Browser-Optionen dafür stehen in playwright.config.ts (Erlaubnis automatisch,
// Testbild statt Kamera)
test.use({ serviceWorkers: 'block', permissions: ['camera'] });
test.beforeEach(async ({ page }) => {
  await useLocalExternals(page);
  // Mitzählen: wie viele Kamera-Spuren geöffnet und wieder beendet wurden, und mit welchen Wünschen
  await page.addInitScript(() => {
    const w = window as unknown as {
      __cam: { opened: number; stopped: number; facings: string[] };
    };
    w.__cam = { opened: 0, stopped: 0, facings: [] };
    const md = navigator.mediaDevices;
    if (!md) return;
    const original = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => {
      const v = c?.video;
      const f = typeof v === 'object' && v && 'facingMode' in v ? (v.facingMode as { ideal?: string }).ideal : '';
      w.__cam.facings.push(String(f));
      const stream = await original(c);
      w.__cam.opened += stream.getTracks().length;
      return stream;
    };
    const stop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function () {
      if (this.readyState === 'live') w.__cam.stopped++;
      return stop.call(this);
    };
  });
});

const cam = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __cam: { opened: number; stopped: number; facings: string[] } }).__cam,
  );

/** JPEG aus dem Browser (einfarbig) */
async function jpeg(page: Page, color: string): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const bytes = await page.evaluate(async (color) => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 900;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('kein Canvas');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1200, 900);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()));
  }, color);
  return { name: `${color.slice(1)}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) };
}

const openChooser = async (page: Page) => {
  await page.goto('/profil');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Neuer Beitrag' }).click();
  const sheet = page.getByRole('dialog', { name: 'Beitrag erstellen' });
  await expect(sheet).toBeVisible();
  return sheet;
};
const waitLive = async (page: Page) => {
  const camera = page.getByRole('dialog', { name: 'Kamera' });
  await expect(camera).toBeVisible();
  await expect(camera.getByRole('button', { name: 'Foto aufnehmen' })).toBeEnabled();
  return camera;
};

test('CAM-1: Plus zeigt die Auswahl; „Bild hochladen“ übernimmt die Fotos in den Beitrag', async ({ page }) => {
  const errors = collectErrors(page);
  const sheet = await openChooser(page);
  await expect(sheet.getByText('Bild hochladen')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Foto aufnehmen' })).toBeVisible();
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const sheetAxe = await new AxeBuilder({ page }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(sheetAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  await sheet.getByLabel('Bild hochladen').setInputFiles([await jpeg(page, '#f2994a'), await jpeg(page, '#6fcf97')]);
  await expect(page).toHaveURL(/\/profil\/neu$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Neuer Beitrag' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('CAM-2: Foto aufnehmen – Vorschau, neu aufnehmen, bestätigen; Kamera wird beendet', async ({ page }) => {
  const errors = collectErrors(page);
  const sheet = await openChooser(page);
  await sheet.getByRole('button', { name: 'Foto aufnehmen' }).click();
  const camera = await waitLive(page);
  // Kamera ohne Auffälligkeiten für Screenreader (Kontrast über bewegtem Bild lässt sich nicht messen)
  const camAxe = await new AxeBuilder({ page })
    .include('dialog[open]')
    .withTags(['wcag2a', 'wcag2aa'])
    .disableRules(['color-contrast'])
    .analyze();
  expect(camAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  await camera.getByRole('button', { name: 'Foto aufnehmen' }).click();
  // Vorschau: Foto statt Live-Bild, Kamera aus
  await expect(camera.getByRole('img', { name: 'Aufgenommenes Foto' })).toBeVisible();
  await expect(camera.locator('video')).toHaveCount(0);
  await expect.poll(async () => (await cam(page)).stopped).toBe((await cam(page)).opened);
  // neu aufnehmen → wieder live
  await camera.getByRole('button', { name: 'Neu aufnehmen' }).click();
  await expect(camera.getByRole('button', { name: 'Foto aufnehmen' })).toBeEnabled();
  await camera.getByRole('button', { name: 'Foto aufnehmen' }).click();
  await camera.getByRole('button', { name: 'Foto verwenden' }).click();
  await expect(page).toHaveURL(/\/profil\/neu$/);
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Kamera' })).toHaveCount(0);
  const c = await cam(page);
  expect(c.opened).toBeGreaterThan(0);
  expect(c.stopped).toBe(c.opened);
  expect(errors).toEqual([]);
});

test('CAM-3: Front- und Rückkamera wechseln; Schließen beendet die Kamera', async ({ page }) => {
  const sheet = await openChooser(page);
  await sheet.getByRole('button', { name: 'Foto aufnehmen' }).click();
  const camera = await waitLive(page);
  expect((await cam(page)).facings).toEqual(['environment']);
  await camera.getByRole('button', { name: 'Zur Frontkamera wechseln' }).click();
  await expect(camera.getByRole('button', { name: 'Zur Rückkamera wechseln' })).toBeVisible();
  await expect(camera.getByRole('button', { name: 'Foto aufnehmen' })).toBeEnabled();
  expect((await cam(page)).facings).toEqual(['environment', 'user']);
  // Vorschau der Frontkamera ist gespiegelt
  await expect(camera.locator('video')).toHaveCSS('transform', /matrix\(-1/);
  await camera.getByRole('button', { name: 'Kamera schließen' }).click();
  await expect(page.getByRole('dialog', { name: 'Kamera' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/profil$/);
  await expect.poll(async () => (await cam(page)).stopped).toBe((await cam(page)).opened);
});

test('CAM-4: Galerie in der Kamera übernimmt das gewählte Bild', async ({ page }) => {
  const sheet = await openChooser(page);
  await sheet.getByRole('button', { name: 'Foto aufnehmen' }).click();
  const camera = await waitLive(page);
  await camera.getByLabel('Aus der Galerie wählen').setInputFiles(await jpeg(page, '#2f80ed'));
  await expect(page).toHaveURL(/\/profil\/neu$/);
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  const c = await cam(page);
  expect(c.stopped).toBe(c.opened);
});

test('CAM-5: Kamera verweigert – Hinweis und Ausweg über Systemkamera und Galerie', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('abgelehnt', 'NotAllowedError'));
  });
  const sheet = await openChooser(page);
  await sheet.getByRole('button', { name: 'Foto aufnehmen' }).click();
  const camera = page.getByRole('dialog', { name: 'Kamera' });
  await expect(camera.getByRole('alert')).toContainText('darf die Kamera nicht verwenden');
  await expect(camera.getByText('Systemkamera öffnen')).toBeVisible();
  await camera.getByLabel('Aus der Galerie wählen').first().setInputFiles(await jpeg(page, '#bb6bd9'));
  await expect(page).toHaveURL(/\/profil\/neu$/);
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
});

test('CAM-6: „Neuer Beitrag“ – Foto aufnehmen und Galerie in der Kamera', async ({ page }) => {
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Posten' }).click();
  await expect(page.getByText('Wähle mindestens ein Foto.')).toBeVisible();
  await page.getByRole('button', { name: 'Foto aufnehmen' }).click();
  const camera = await waitLive(page);
  await camera.getByRole('button', { name: 'Foto aufnehmen' }).click();
  await camera.getByRole('button', { name: 'Foto verwenden' }).click();
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Foto aufnehmen' }).click();
  const again = await waitLive(page);
  await again.getByLabel('Aus der Galerie wählen').setInputFiles(await jpeg(page, '#27ae60'));
  await expect(page.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Kamera' })).toHaveCount(0);
});

test('CAM-7: Das Formular „Neuer Beitrag“ bleibt beim Wischen an seinem Platz', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  // sehr langer Eintrag im Auswahlfeld (Fang mit langem Gewässernamen) darf nichts aufweiten
  await page.getByRole('button', { name: /^Mit Fang verknüpfen/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Mit Fang verknüpfen' });
  await sheet.locator('select').evaluate((s) => {
    const o = document.createElement('option');
    o.textContent =
      'Fang · Hecht · 72 cm · Naturschutzgebiet Baggersee Hohendeicher See Nordufer Angelstelle Drei · 21.10.2026';
    s.appendChild(o);
  });
  await sheet.getByRole('button', { name: 'Fertig' }).click();
  const form = page.locator('form');
  const geometry = () =>
    page.evaluate(() => {
      const main = document.querySelector('#main') as HTMLElement;
      const f = document.querySelector('form') as HTMLElement;
      const r = f.getBoundingClientRect();
      return {
        mainScroll: main.scrollWidth,
        mainClient: main.clientWidth,
        mainLeft: main.scrollLeft,
        formLeft: Math.round(r.left),
        formWidth: Math.round(r.width),
      };
    });
  const before = await geometry();
  expect(before.mainScroll).toBeLessThanOrEqual(before.mainClient);
  expect(before.formWidth).toBeLessThanOrEqual(before.mainClient);
  // das Formular nimmt nur senkrechte Gesten an
  await expect(form).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  // echte Wischgeste nach links und rechts
  const box = await form.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  for (const dx of [-250, 250]) {
    await cdp.send('Input.synthesizeScrollGesture', {
      x: Math.round((box?.x ?? 0) + 150),
      y: Math.round((box?.y ?? 0) + 120),
      xDistance: dx,
      yDistance: 0,
      gestureSourceType: 'touch',
    });
  }
  const after = await geometry();
  expect(after).toEqual(before);
  // senkrecht scrollen geht weiter (das Formular ist kurz geworden: Platz schaffen)
  await form.evaluate((f) => ((f as HTMLElement).style.paddingBottom = '1500px'));
  await page.locator('#main').evaluate((m) => m.scrollBy(0, 200));
  expect(await page.locator('#main').evaluate((m) => m.scrollTop)).toBeGreaterThan(0);
});
