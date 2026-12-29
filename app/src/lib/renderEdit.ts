// Fotobearbeitung zeichnen: Ausschnitt, Drehung und Spiegelung per Canvas, Farben per `adjustPixels`.
// Dieselbe Funktion für Vorschau (klein) und Ergebnis (voll), damit beides gleich aussieht.
import { adjustPixels } from '../domain/colorAdjust';
import { frameAspect, geometry, outputSize, type EditState } from '../domain/photoEdit';
import { PHOTO_MAX_EDGE, PHOTO_QUALITY, THUMB_MAX_EDGE } from '../domain/photo';
import { PhotoReadError, type ProcessedPhoto } from './processPhoto';

export interface EditSource {
  image: ImageBitmap;
  width: number;
  height: number;
}

export async function loadEditSource(blob: Blob): Promise<EditSource> {
  try {
    const image = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return { image, width: image.width, height: image.height };
  } catch {
    throw new PhotoReadError('Bild nicht lesbar');
  }
}

/** Seitenverhältnis des Rahmens für diese Quelle und diesen Zustand */
export const aspectOf = (src: EditSource, s: EditState) => frameAspect(s, src.width, src.height);

/** Zeichnet das bearbeitete Bild in `canvas` (Größe wird gesetzt: längste Kante `maxEdge`) */
export function renderEdit(canvas: HTMLCanvasElement, src: EditSource, s: EditState, maxEdge: number): void {
  const { w: ow, h: oh } = outputSize(aspectOf(src, s), maxEdge);
  canvas.width = ow;
  canvas.height = oh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new PhotoReadError('Canvas nicht verfügbar');
  const g = geometry(s, src.width, src.height, ow, oh);
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ow, oh);
  ctx.save();
  ctx.translate(ow / 2, oh / 2);
  ctx.rotate((s.fine * Math.PI) / 180);
  ctx.scale(g.scale, g.scale);
  ctx.translate(-s.cx * g.sw, -s.cy * g.sh);
  ctx.translate(g.sw / 2, g.sh / 2);
  ctx.scale(s.flip ? -1 : 1, 1);
  ctx.rotate((s.quarter * Math.PI) / 2);
  ctx.drawImage(src.image, -src.width / 2, -src.height / 2);
  ctx.restore();
  const hasColor =
    s.adjust.brightness !== 0 ||
    s.adjust.contrast !== 0 ||
    s.adjust.saturation !== 0 ||
    s.adjust.warmth !== 0 ||
    (s.filter !== 'none' && s.filterStrength > 0);
  if (hasColor) {
    const img = ctx.getImageData(0, 0, ow, oh);
    adjustPixels(img.data, s.adjust, s.filter, s.filterStrength);
    ctx.putImageData(img, 0, 0);
  }
}

/** Ergebnis als Bilddatei (JPEG, ohne Metadaten) */
export async function exportEdit(src: EditSource, s: EditState, maxEdge: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  renderEdit(canvas, src, s, maxEdge);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
  if (!blob) throw new PhotoReadError('Bild konnte nicht kodiert werden');
  return blob;
}

/** Bearbeitetes Foto in den Größen der Beitragsfotos (Hauptbild + Vorschaubild), ohne Metadaten */
export async function exportPhoto(src: EditSource, s: EditState): Promise<ProcessedPhoto> {
  const main = document.createElement('canvas');
  renderEdit(main, src, s, PHOTO_MAX_EDGE);
  const thumbCanvas = document.createElement('canvas');
  renderEdit(thumbCanvas, src, s, THUMB_MAX_EDGE);
  const toBlob = (c: HTMLCanvasElement) =>
    new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', PHOTO_QUALITY));
  const [blob, thumb] = await Promise.all([toBlob(main), toBlob(thumbCanvas)]);
  if (!blob || !thumb) throw new PhotoReadError('Bild konnte nicht kodiert werden');
  return { blob, thumb, mime: 'image/jpeg', width: main.width, height: main.height };
}
