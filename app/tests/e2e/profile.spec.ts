import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { collectErrors, startCatchAt, useLocalExternals, waitForApp, animationsDone } from './helpers';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await useLocalExternals(page);
});

// Kontrast erst messen, wenn Ein-/Ausblendungen (Hinweise, Seitenwechsel) fertig sind – unter Last sonst wackelig
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
const axe = async (page: Page) => {
  await settled(page);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
};
/** Optionen eines eigenen Beitrags (Detailansicht, „⋯“ rechts neben dem Namen) */
const openPostMenu = async (page: Page) => {
  await page.getByRole('button', { name: 'Optionen für den Beitrag' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Optionen für den Beitrag' })).toBeVisible();
};
const closePostMenu = (page: Page) => page.keyboard.press('Escape');
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** JPEG aus dem Browser (einfarbig mit Verlauf) */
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

test('PRF-4: Profil einrichten, Beitrag mit zwei Fotos posten, ansehen, Text ändern, löschen und zurückholen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitForApp(page);
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(nav.getByRole('link')).toHaveText(['Karte', 'Fangbuch', 'Feed', 'Profil', 'Wetter', 'Mehr']);
  await nav.getByRole('link', { name: 'Profil' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  await expect(page.getByText('Noch keine Beiträge')).toBeVisible();
  await expect(page.getByText('Follower', { exact: true })).toBeVisible();
  await expect(page.getByText('Gefolgt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Profil teilen' }).click();
  await expect(page.getByText('Zum Teilen brauchst du ein Konto', { exact: false })).toBeVisible();
  expect(await axe(page)).toEqual([]);

  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Profilbild wählen').setInputFiles(await jpeg(page, '#1f7a8c'));
  await page
    .getByRole('dialog', { name: 'Profilbild zuschneiden' })
    .getByRole('button', { name: 'Übernehmen' })
    .click();
  await expect(page.getByRole('img', { name: 'Profilbild' })).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bitte einen Namen eingeben.')).toBeVisible();
  await page.getByLabel('Name').fill('Kevin');
  await page.getByLabel('Über dich').fill('📍 Rursee\n🎣 Hecht und Zander');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Kevin', { exact: true })).toBeVisible();
  await expect(page.getByText(/Hecht und Zander/)).toBeVisible();
  // Profilbild auch in der Leiste
  await expect(nav.getByRole('link', { name: 'Profil' }).locator('img')).toBeVisible();

  // Plus → Auswahl „Bild hochladen / Foto aufnehmen“ → Bilder wählen → „Neuer Beitrag“ mit den Fotos
  await page.getByRole('button', { name: 'Neuer Beitrag' }).click();
  await page
    .getByRole('dialog', { name: 'Beitrag erstellen' })
    .getByLabel('Bild hochladen')
    .setInputFiles([await jpeg(page, '#f2994a'), await jpeg(page, '#6fcf97')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Neuer Beitrag' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  await page.getByLabel('Text').fill('Erster Abend am Rursee');
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Posten' }).click();

  const grid = page.getByRole('list', { name: 'Beiträge' });
  await expect(grid.getByRole('link')).toHaveCount(1);
  await expect(page.locator('section strong').first()).toHaveText('1');
  expect(await noOverflow(page)).toBe(true);
  expect(await axe(page)).toEqual([]);

  await grid.getByRole('link', { name: /Erster Abend/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Beitrag' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Foto 2' })).toBeAttached();
  await openPostMenu(page);
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Text').fill('Erster Abend am Rursee – zwei Bisse');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Erster Abend am Rursee – zwei Bisse')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await axe(page)).toEqual([]);

  await openPostMenu(page);
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Beitrag gelöscht.')).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText('Beitrag wiederhergestellt.')).toBeVisible();
  await expect(grid.getByRole('link')).toHaveCount(1);

  // bleibt nach Neustart
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('list', { name: 'Beiträge' }).getByRole('link')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('PRF-5: Beitrag aus einem Fang – Fangfoto wird übernommen, Beitrag verweist auf den Fang', async ({
  page,
}) => {
  await page.goto('/');
  await waitForApp(page);
  await page.waitForFunction(() => !!window.__fangpunktMap?.getLayer('fp-places'), null, { timeout: 30_000 });
  await startCatchAt(page);
  const form = page.getByRole('dialog', { name: 'Fang oder Kontakt erfassen' });
  await form.getByLabel('Fischart').selectOption({ label: 'Hecht' });
  // Länge im Formular (Details aufklappen, falls nötig)
  const len = form.getByLabel(/^Länge/);
  if (!(await len.isVisible()))
    await form
      .getByText(/Mehr Angaben|Details/)
      .first()
      .click();
  await len.fill('68');
  await form.getByLabel('Aus Galerie').setInputFiles(await jpeg(page, '#2d9cdb'));
  await expect(form.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Fang gespeichert.')).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Fangbuch' }).click();
  await page.getByRole('link', { name: /Hecht/ }).first().click();
  await page.getByRole('button', { name: 'Im Profil posten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Neuer Beitrag' })).toBeVisible();
  // Angaben stehen als Zeilen; jede öffnet ein Blatt
  await page.getByRole('button', { name: /^Mit Fang verknüpfen/ }).click();
  const catchSheet = page.getByRole('dialog', { name: 'Mit Fang verknüpfen' });
  await expect(catchSheet.getByLabel('Mit Fang verknüpfen')).toHaveValue(/.+/);
  await expect(catchSheet.getByRole('button', { name: 'Fangfoto 1 übernehmen' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await catchSheet.getByRole('button', { name: 'Fertig' }).click();
  // Fischart und Länge sind aus dem Fang vorausgefüllt (freiwillig, änderbar)
  await page.getByRole('button', { name: /^Fischart & Länge/ }).click();
  const info = page.getByRole('dialog', { name: 'Fischart & Länge' });
  await expect(info.getByLabel('Fischart')).toHaveValue('pike');
  await expect(info.getByLabel('Länge in cm')).toHaveValue('68');
  await info.getByLabel('Länge in cm').fill('300');
  await info.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Posten' }).click();
  // bei falscher Länge öffnet sich das Blatt mit der Meldung wieder
  await expect(
    page.getByText('Bitte eine Länge zwischen 1 und 250 cm eingeben – oder das Feld leer lassen.'),
  ).toBeVisible();
  await info.getByLabel('Länge in cm').fill('68,5');
  await info.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Posten' }).click();

  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  // Fischart · Länge stehen unter dem Namen
  await expect(page.getByRole('article').first().locator('header')).toContainText('Hecht · 68,5 cm');
  await openPostMenu(page);
  await page.getByRole('link', { name: /^Zum Fang: Fang · Hecht/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fang' })).toBeVisible();

  // Statistik ist ein Reiter im Fangbuch
  await nav.getByRole('link', { name: 'Fangbuch' }).click();
  await page.getByRole('navigation', { name: 'Fangbuch' }).getByRole('link', { name: 'Statistik' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Statistik' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Fangbuch' })).toHaveClass(/active/);
});

test('PRF-6: Gefällt mir per Daumen und Doppeltipp, Kommentare im Fenster von unten, Sichtbarkeit pro Beitrag', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#2d9cdb'));
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByRole('button', { name: /^Sichtbar für/ }).click();
  const visSheet = page.getByRole('dialog', { name: 'Sichtbar für' });
  await visSheet.getByRole('radio', { name: 'Alle' }).check({ force: true });
  await visSheet.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await openPostMenu(page);
  await expect(page.getByText(/Sichtbar für: Alle/)).toBeVisible();
  await closePostMenu(page);

  const like = page.getByRole('button', { name: 'Gefällt mir' });
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('1 „Gefällt mir“-Angabe')).toBeVisible();
  await like.click();
  await expect(page.getByText(/„Gefällt mir“-Angabe/)).toHaveCount(0);
  // Doppeltipp auf das Foto setzt „Gefällt mir“, nimmt es aber nie zurück
  const slide = page.locator('li[aria-roledescription="slide"]').first();
  await slide.dblclick();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await slide.dblclick();
  await expect(like).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Kommentieren' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kommentare' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Schreib den ersten Kommentar.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Senden' })).toBeDisabled();
  await sheet.getByRole('button', { name: '🎣 einfügen' }).click();
  await sheet.getByLabel('Kommentar hinzufügen').press('End');
  await sheet.getByLabel('Kommentar hinzufügen').pressSequentially(' Petri Heil!');
  await sheet.getByLabel('Kommentar hinzufügen').press('Enter');
  await expect(sheet.getByText('🎣 Petri Heil!')).toBeVisible();
  await expect(sheet.getByLabel('Kommentar hinzufügen')).toHaveValue('');
  expect(await axe(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await axe(page)).toEqual([]);

  await sheet.getByRole('button', { name: 'Kommentar löschen' }).click();
  await expect(sheet.getByText('🎣 Petri Heil!')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(sheet.getByText('🎣 Petri Heil!')).toBeVisible();
  // Escape schließt (Herunterziehen: Touch, siehe PRF-7)
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: '1 Kommentar ansehen' })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);

  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('button', { name: 'Gefällt mir' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '1 Kommentar', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Kommentare' }).getByText('🎣 Petri Heil!')).toBeVisible();
  expect(errors).toEqual([]);
});

test('PRF-7: Kommentar-Fenster schließt beim Herunterziehen, kurzes Ziehen federt zurück', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Touch über CDP');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#27ae60'));
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await page.getByRole('button', { name: 'Kommentieren' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kommentare' });
  await expect(sheet).toBeVisible();
  // erst messen, wenn das Fenster fertig hereingefahren ist (unter Last sonst zu tief)
  await animationsDone(sheet);
  const top = (await sheet.getByRole('heading', { name: 'Kommentare' }).boundingBox())?.y ?? 200;

  const cdp = await page.context().newCDPSession(page);
  const drag = async (dist: number, stepMs: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: top }] });
    for (let d = 20; d <= dist; d += 20) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: 195, y: top + d }],
      });
      await page.waitForTimeout(stepMs);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // langsam und kurz: federt zurück
  await drag(60, 120);
  await expect(sheet).toBeVisible();
  // Zurückfedern abwarten, bevor der zweite Zug beginnt
  await animationsDone(sheet);
  await drag(360, 20);
  await expect(sheet).toBeHidden();
});

test('PRF-15: Foto-Karussell – Wischen mit leichter senkrechter Abweichung blättert weiter, die Seite scrollt nicht mit', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Touch über CDP');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page
    .getByLabel('Fotos wählen')
    .setInputFiles([await jpeg(page, '#27ae60'), await jpeg(page, '#c0392b')]);
  await expect(page.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  const list = page.getByRole('list', { name: 'Fotos' });
  await expect(list).toBeVisible();
  const box = (await list.boundingBox()) as { x: number; y: number; width: number; height: number };
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, yy: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: yy }] });
  const scrollBefore = await page.evaluate(() => document.getElementById('main')?.scrollTop ?? 0);
  await touch('touchStart', 300, y);
  // Finger driftet beim Wischen leicht nach unten
  for (const [dx, dy] of [
    [-8, 4],
    [-24, 9],
    [-60, 14],
    [-120, 20],
    [-180, 24],
  ] as const)
    await touch('touchMove', 300 + dx, y + dy);
  await touch('touchEnd', 120, y + 24);
  const second = page.getByRole('listitem', { name: 'Foto 2 von 2' });
  await expect.poll(async () => Math.abs(((await second.boundingBox())?.x ?? 999) - box.x)).toBeLessThan(2);
  const scrollAfter = await page.evaluate(() => document.getElementById('main')?.scrollTop ?? 0);
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(2);
});

/** JPEG mit zwei Hälften: links `left`, rechts `right` */
async function twoTone(page: Page, left: string, right: string) {
  const bytes = await page.evaluate(
    async ([left, right]) => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 900;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('kein Canvas');
      ctx.fillStyle = left;
      ctx.fillRect(0, 0, 600, 900);
      ctx.fillStyle = right;
      ctx.fillRect(600, 0, 600, 900);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
      return Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()));
    },
    [left, right] as const,
  );
  return { name: 'zwei.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) };
}

/** Größe und Farbe in der Mitte des Profilbilds auf der Profilseite */
const avatarPixel = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('img', { name: 'Profilbild' })
    .first()
    .evaluate(async (el) => {
      const img = el as HTMLImageElement;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('kein Canvas');
      ctx.drawImage(img, 0, 0);
      const [r, g, b] = ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return { w: img.naturalWidth, h: img.naturalHeight, r: r ?? 0, g: g ?? 0, b: b ?? 0 };
    });

test('PRF-8: Profilbild zuschneiden – verschieben, zoomen, zurücksetzen, abbrechen behält das alte Bild', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/bearbeiten');
  await waitForApp(page);
  await page.getByLabel('Name').fill('Kevin');

  // Abbrechen: kein Bild übernommen
  await page.getByLabel('Profilbild wählen').setInputFiles(await twoTone(page, '#c0392b', '#1f7a8c'));
  const dialog = page.getByRole('dialog', { name: 'Profilbild zuschneiden' });
  await expect(dialog.getByRole('group', { name: /Bildausschnitt/ }).locator('img')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await noOverflow(page)).toBe(true);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Bild entfernen' })).toHaveCount(0);

  // Wählen, nach rechts ziehen → linke (rote) Hälfte im Kreis
  await page.getByLabel('Profilbild wählen').setInputFiles(await twoTone(page, '#c0392b', '#1f7a8c'));
  const frame = dialog.getByRole('group', { name: /Bildausschnitt/ });
  await expect(frame.locator('img')).toBeVisible();
  const box = await frame.boundingBox();
  if (!box) throw new Error('kein Rahmen');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 1.4, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  // Zoomen per Regler und Tastatur, Zurücksetzen stellt den Start wieder her
  const zoom = dialog.getByRole('slider', { name: 'Zoom' });
  await zoom.fill('2');
  await expect(zoom).toHaveValue('2');
  await dialog.getByRole('button', { name: 'Zurücksetzen' }).click();
  await expect(zoom).toHaveValue('1');
  await frame.focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowLeft');
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Kevin', { exact: true })).toBeVisible();
  const px = await avatarPixel(page);
  // quadratisch gespeichert (rund nur in der Anzeige), Mitte rot = linke Bildhälfte
  expect(px.w).toBe(px.h);
  expect(px.r).toBeGreaterThan(150);
  expect(px.b).toBeLessThan(100);
  expect(errors).toEqual([]);
});

/** Ist gerade etwas auf der Hecht-Ebene gezeichnet? */
const pikeVisible = (page: Page) =>
  page
    .locator('canvas[aria-hidden="true"]')
    .first()
    .evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const ctx = c.getContext('2d');
      if (!ctx || !c.width || !c.height) return false;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4 * 7) if ((d[i] ?? 0) > 0) return true;
      return false;
    });

test('PRF-9: Doppeltipp – Hecht schwimmt im Bild zum Daumen, setzt „Gefällt mir“ einmal und nimmt nie zurück; Verlassen mittendrin verliert nichts', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#2d9cdb'));
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  const like = page.getByRole('button', { name: 'Gefällt mir' });
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  const slide = page.locator('li[aria-roledescription="slide"]').first();
  const box = await slide.boundingBox();
  if (!box) throw new Error('kein Foto');

  // Doppeltipp: Hecht ist zu sehen, der Daumen wechselt erst, wenn er ankommt
  await slide.dblclick({ position: { x: box.width * 0.7, y: box.height * 0.3 } });
  await expect.poll(() => pikeVisible(page)).toBe(true);
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('1 „Gefällt mir“-Angabe')).toBeVisible();
  // danach ist die Ebene wieder leer, der Daumen bleibt gesetzt
  await expect.poll(() => pikeVisible(page), { timeout: 10_000 }).toBe(false);
  await slide.dblclick();
  await page.waitForTimeout(1300);
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('1 „Gefällt mir“-Angabe')).toBeVisible();
  // Knopf nimmt weiterhin zurück
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'false');

  // Wischen im Karussell ist kein Doppeltipp
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(1000);
  await expect(like).toHaveAttribute('aria-pressed', 'false');

  // Mitten in der Animation die Seite verlassen: „Gefällt mir“ wird trotzdem gesetzt
  const url = page.url();
  await slide.dblclick();
  // erst gehen, wenn der Doppeltipp erkannt ist (Hecht schwimmt)
  await expect.poll(() => pikeVisible(page)).toBe(true);
  await page
    .getByRole('link', { name: /Zurück/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  // gespeichert, bevor neu geladen wird
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open('fangpunkt');
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        const n = await new Promise<number>((resolve) => {
          const all = db.transaction('postLikes').objectStore('postLikes').getAll();
          all.onsuccess = () =>
            resolve((all.result as { deletedAt?: string }[]).filter((l) => !l.deletedAt).length);
        });
        db.close();
        return n;
      }),
    )
    .toBe(1);
  await page.goto(url);
  await waitForApp(page);
  await expect(page.getByRole('button', { name: 'Gefällt mir' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('PRF-10: Doppeltipp bei reduzierter Bewegung – kein Hecht, „Gefällt mir“ sofort', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#2d9cdb'));
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  const like = page.getByRole('button', { name: 'Gefällt mir' });
  await page.locator('li[aria-roledescription="slide"]').first().dblclick();
  await expect(like).toHaveAttribute('aria-pressed', 'true', { timeout: 300 });
  expect(await pikeVisible(page)).toBe(false);
});

test('SHR-1: eigenen Beitrag teilen – Foto und Text gehen ans Teilen-Menü, ohne Fangort', async ({
  page,
}) => {
  const errors = collectErrors(page);
  // Am Computer gibt es kein Teilen-Menü: Ersatz, der festhält, was geteilt würde
  await page.addInitScript(() => {
    const w = window as unknown as { __shared?: unknown };
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (d: { title: string; text: string; files?: File[] }) => {
        w.__shared = { title: d.title, text: d.text, files: (d.files ?? []).map((f) => [f.name, f.type]) };
        return Promise.resolve();
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#2d9cdb'));
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByLabel('Text').fill('Abendbiss am Steg');
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();

  await page.getByRole('button', { name: 'Teilen' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __shared?: unknown }).__shared))
    .toEqual({
      title: 'Beitrag',
      text: 'Abendbiss am Steg\n\nGeteilt aus Fangpunkt – fangpunkt.com',
      files: [
        [
          expect.stringMatching(/^fangpunkt-\d{4}-\d{2}-\d{2}-1\.(jpg|webp)$/),
          expect.stringMatching(/^image\//),
        ],
      ],
    });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('SHR-1: ohne Teilen-Funktion des Geräts gibt es keinen Teilen-Knopf', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#27ae60'));
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await expect(page.getByRole('button', { name: 'Gefällt mir' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Teilen' })).toHaveCount(0);
});

test('PRF-12: freiwillige Angaben (Lieblingsfische, Methoden, Region) und angeheftete Beiträge', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/profil/bearbeiten');
  await waitForApp(page);
  await page.getByLabel('Name').fill('Kevin');
  const add = page.getByLabel('Fischart hinzufügen');
  await add.selectOption({ label: 'Hecht' });
  await add.selectOption({ label: 'Zander' });
  await expect(page.getByRole('button', { name: 'Hecht entfernen' })).toBeVisible();
  await page.getByRole('button', { name: 'Zander entfernen' }).click();
  await expect(page.getByRole('button', { name: 'Zander entfernen' })).toHaveCount(0);
  await page
    .getByRole('group', { name: 'Bevorzugte Methoden' })
    .getByRole('button', { name: 'Jiggen' })
    .click();
  await expect(page.getByRole('button', { name: 'Jiggen' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Region').selectOption({ label: 'Nordrhein-Westfalen' });
  expect(await noOverflow(page)).toBe(true);
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Speichern' }).click();

  await expect(page).toHaveURL(/\/profil$/);
  const facts = page.locator('dl');
  await expect(facts).toContainText('Hecht');
  await expect(facts).toContainText('Jiggen');
  await expect(facts).toContainText('Nordrhein-Westfalen');
  await expect(page.getByRole('heading', { name: 'Highlights' })).toHaveCount(0);

  // Beitrag anlegen und anheften
  await page.goto('/profil/neu');
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, '#e67e22'));
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByLabel('Text').fill('Mein bester Hecht');
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await openPostMenu(page);
  await page.getByRole('button', { name: 'Im Profil anheften' }).click();
  await expect(page.getByText('Im Profil angeheftet.')).toBeVisible();
  await openPostMenu(page);
  await expect(page.getByRole('button', { name: 'Nicht mehr anheften' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.goto('/profil');
  await waitForApp(page);
  const hl = page.getByRole('region', { name: 'Highlights' });
  await expect(hl.getByRole('link')).toHaveCount(1);
  expect(await noOverflow(page)).toBe(true);
  expect(await axe(page)).toEqual([]);

  // Lösen entfernt das Highlight
  await hl.getByRole('link').click();
  await openPostMenu(page);
  await page.getByRole('button', { name: 'Nicht mehr anheften' }).click();
  await expect(page.getByText('Nicht mehr angeheftet.')).toBeVisible();
  await openPostMenu(page);
  await expect(page.getByRole('button', { name: 'Im Profil anheften' })).toBeVisible();
  await page.goto('/profil');
  await waitForApp(page);
  await expect(page.getByRole('heading', { name: 'Highlights' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('PRF-14: Beitrag antippen – darunter folgen die älteren Beiträge; Fischart · Länge unter dem Namen; Optionen über „⋯“', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/profil');
  await waitForApp(page);
  for (const [color, text, species] of [
    ['#2d9cdb', 'Erster', 'Hecht'],
    ['#27ae60', 'Zweiter', ''],
    ['#e67e22', 'Dritter', 'Zander'],
  ] as const) {
    await page.goto('/profil/neu');
    await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page, color));
    await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
    await page.getByLabel('Text').fill(text);
    if (species) {
      await page.getByRole('button', { name: /^Fischart & Länge/ }).click();
      const info = page.getByRole('dialog', { name: 'Fischart & Länge' });
      await info.getByLabel('Fischart').selectOption({ label: species });
      await info.getByLabel('Länge in cm').fill('71');
      await info.getByRole('button', { name: 'Fertig' }).click();
    }
    await page.getByRole('button', { name: 'Posten' }).click();
    await expect(page).toHaveURL(/\/profil$/);
  }
  // Raster: neuester zuerst → der mittlere ist „Zweiter“
  await page
    .getByRole('list', { name: 'Beiträge' })
    .getByRole('link', { name: /Zweiter/ })
    .click();
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Zweiter');
  await expect(cards.nth(1)).toContainText('Erster');
  // Fischart · Länge im Kopf, nicht unter dem Bild
  await expect(cards.nth(1).locator('header')).toContainText('Hecht · 71 cm');
  await expect(cards.nth(0).locator('header')).not.toContainText('cm');
  // unter dem Bild keine Hinweise oder Knöpfe mehr
  await expect(cards.nth(0).getByRole('button', { name: 'Löschen' })).toHaveCount(0);
  await expect(cards.nth(0).getByText(/nur auf deinem Gerät/)).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);
  expect(await axe(page)).toEqual([]);

  // „⋯“ des zweiten Beitrags: Optionen gelten für ihn
  await cards.nth(1).getByRole('button', { name: 'Optionen für den Beitrag' }).click();
  const menu = page.getByRole('dialog', { name: 'Optionen für den Beitrag' });
  await expect(menu.getByRole('button', { name: 'Bearbeiten' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Im Profil anheften' })).toBeVisible();
  await expect(menu.getByText(/Nur auf diesem Gerät/)).toBeVisible();
  await menu.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Beitrag gelöscht.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Beiträge' }).getByRole('link')).toHaveCount(2);
  await expect(page.getByRole('list', { name: 'Beiträge' })).not.toContainText('Erster');
  expect(errors).toEqual([]);
});
