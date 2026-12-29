// Fotobearbeitung (Wunsch Nutzer 2026-12-29): Zuschneiden, Ausschnitt/Zentrierung, Drehen, Anpassen, Filter.
// Reine Geometrie ohne Canvas: Der Zustand beschreibt, welcher Teil des Bildes im Rahmen (Seitenverhältnis)
// steht. Rahmen ist immer ganz vom Bild bedeckt – es entstehen nie leere Ränder.
import { FILTER_IDS, NO_ADJUST, isNoAdjust, type Adjust, type FilterId } from './colorAdjust';
import { PHOTO_MAX_EDGE } from './photo';

export type CropKind = 'feed' | 'square' | 'wide' | 'original';

export const CROPS: Record<Exclude<CropKind, 'original'>, number> = {
  /** 4:5 hochkant, wie im Feed */
  feed: 4 / 5,
  square: 1,
  wide: 16 / 9,
};

export const MAX_ZOOM = 4;
export const MAX_FINE = 45;

export interface EditState {
  crop: CropKind;
  /** ≥ 1, 1 = Rahmen gerade bedeckt */
  zoom: number;
  /** Bildpunkt in der Rahmenmitte, 0–1 (Bild nach Drehen in 90°-Schritten und Spiegeln, vor der Feindrehung) */
  cx: number;
  cy: number;
  /** Viertelumdrehungen im Uhrzeigersinn, 0–3 */
  quarter: number;
  /** Feindrehung in Grad, −45 … 45 */
  fine: number;
  flip: boolean;
  adjust: Adjust;
  filter: FilterId;
  /** 0–100 */
  filterStrength: number;
}

export const DEFAULT_EDIT: EditState = {
  crop: 'feed',
  zoom: 1,
  cx: 0.5,
  cy: 0.5,
  quarter: 0,
  fine: 0,
  flip: false,
  adjust: NO_ADJUST,
  filter: 'none',
  filterStrength: 100,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Bildgröße nach den Viertelumdrehungen (bei 90°/270° vertauscht) */
export function turnedSize(w: number, h: number, quarter: number) {
  return quarter % 2 === 0 ? { w, h } : { w: h, h: w };
}

/** Seitenverhältnis (Breite/Höhe) des Rahmens */
export function frameAspect(s: Pick<EditState, 'crop' | 'quarter'>, w: number, h: number): number {
  if (s.crop !== 'original') return CROPS[s.crop];
  const t = turnedSize(w, h, s.quarter);
  return t.w / t.h;
}

/** Ausgabegröße: längste Kante höchstens `maxEdge`, Seitenverhältnis des Rahmens */
export function outputSize(aspect: number, maxEdge = PHOTO_MAX_EDGE) {
  const w = aspect >= 1 ? maxEdge : Math.round(maxEdge * aspect);
  const h = aspect >= 1 ? Math.round(maxEdge / aspect) : maxEdge;
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

interface Geometry {
  /** Maßstab Quelle → Ausgabe */
  scale: number;
  /** Spielraum für den Mittelpunkt in Quellpunkten */
  slackX: number;
  slackY: number;
  /** Quellgröße nach Viertelumdrehungen */
  sw: number;
  sh: number;
}

/** Maßstab und Spielraum für Rahmen `ow`×`oh` (Ausgabepunkte) */
export function geometry(s: EditState, srcW: number, srcH: number, ow: number, oh: number): Geometry {
  const { w: sw, h: sh } = turnedSize(srcW, srcH, s.quarter);
  const a = rad(s.fine);
  const c = Math.abs(Math.cos(a));
  const n = Math.abs(Math.sin(a));
  const hw = ow / 2;
  const hh = oh / 2;
  // ein um den Winkel gedrehter Rahmen belegt im Bild diese halben Kantenlängen
  const needX = hw * c + hh * n;
  const needY = hw * n + hh * c;
  const min = Math.max((2 * needX) / sw, (2 * needY) / sh);
  const scale = min * clamp(s.zoom, 1, MAX_ZOOM);
  return { scale, slackX: Math.max(0, (sw * scale) / 2 - needX) / scale, slackY: Math.max(0, (sh * scale) / 2 - needY) / scale, sw, sh };
}

/** Hält den Mittelpunkt so, dass der Rahmen bedeckt bleibt */
export function clampCenter(s: EditState, srcW: number, srcH: number, ow: number, oh: number): EditState {
  const g = geometry(s, srcW, srcH, ow, oh);
  const cx = g.sw > 0 ? clamp(s.cx, 0.5 - g.slackX / g.sw, 0.5 + g.slackX / g.sw) : 0.5;
  const cy = g.sh > 0 ? clamp(s.cy, 0.5 - g.slackY / g.sh, 0.5 + g.slackY / g.sh) : 0.5;
  return { ...s, cx, cy };
}

/** Verschiebt das Bild um `dx`/`dy` Ausgabepunkte (Finger nach rechts = Bild nach rechts) */
export function panBy(s: EditState, dx: number, dy: number, srcW: number, srcH: number, ow: number, oh: number): EditState {
  const g = geometry(s, srcW, srcH, ow, oh);
  const a = rad(s.fine);
  // Bewegung im Rahmen in Bildrichtung zurückdrehen, dann durch den Maßstab teilen
  const ix = (dx * Math.cos(a) + dy * Math.sin(a)) / g.scale;
  const iy = (-dx * Math.sin(a) + dy * Math.cos(a)) / g.scale;
  return clampCenter({ ...s, cx: s.cx - ix / g.sw, cy: s.cy - iy / g.sh }, srcW, srcH, ow, oh);
}

/** Zoom ändern (Mittelpunkt bleibt, Spielraum schrumpft mit) */
export function setZoom(s: EditState, zoom: number, srcW: number, srcH: number, ow: number, oh: number): EditState {
  return clampCenter({ ...s, zoom: clamp(zoom, 1, MAX_ZOOM) }, srcW, srcH, ow, oh);
}

/** Bild in die Mitte des Rahmens setzen (Zoom bleibt) */
export const centered = (s: EditState): EditState => ({ ...s, cx: 0.5, cy: 0.5 });

export function setFine(s: EditState, fine: number, srcW: number, srcH: number, ow: number, oh: number): EditState {
  return clampCenter({ ...s, fine: clamp(Math.round(fine * 2) / 2, -MAX_FINE, MAX_FINE) }, srcW, srcH, ow, oh);
}

/** 90°-Drehung; das Seitenverhältnis „Original“ folgt, der Ausschnitt wird zurückgesetzt */
export function turn(s: EditState, dir: 1 | -1): EditState {
  return { ...s, quarter: (s.quarter + dir + 4) % 4, zoom: 1, cx: 0.5, cy: 0.5 };
}

export function toggleFlip(s: EditState): EditState {
  return { ...s, flip: !s.flip, cx: 1 - s.cx };
}

/** Haben die Regler/Filter/Geometrie etwas verändert? (Der Rahmen allein zählt auch: 4:5 schneidet zu.) */
export function isUntouched(s: EditState): boolean {
  return (
    s.crop === 'original' &&
    s.zoom === 1 &&
    s.quarter === 0 &&
    s.fine === 0 &&
    !s.flip &&
    isNoAdjust(s.adjust) &&
    (s.filter === 'none' || s.filterStrength === 0) &&
    s.cx === 0.5 &&
    s.cy === 0.5
  );
}

/** Zustand aus gespeicherten Daten prüfen (nie blind vertrauen) */
export function parseEdit(v: unknown): EditState {
  if (!v || typeof v !== 'object') return DEFAULT_EDIT;
  const o = v as Record<string, unknown>;
  const num = (x: unknown, d: number, lo: number, hi: number) =>
    typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : d;
  const adj = (o.adjust ?? {}) as Record<string, unknown>;
  const crop = (['feed', 'square', 'wide', 'original'] as const).find((k) => k === o.crop) ?? DEFAULT_EDIT.crop;
  const filter = FILTER_IDS.find((k) => k === o.filter) ?? 'none';
  return {
    crop,
    zoom: num(o.zoom, 1, 1, MAX_ZOOM),
    cx: num(o.cx, 0.5, 0, 1),
    cy: num(o.cy, 0.5, 0, 1),
    quarter: Math.round(num(o.quarter, 0, 0, 3)),
    fine: num(o.fine, 0, -MAX_FINE, MAX_FINE),
    flip: o.flip === true,
    adjust: {
      brightness: num(adj.brightness, 0, -100, 100),
      contrast: num(adj.contrast, 0, -100, 100),
      saturation: num(adj.saturation, 0, -100, 100),
      warmth: num(adj.warmth, 0, -100, 100),
    },
    filter,
    filterStrength: num(o.filterStrength, 100, 0, 100),
  };
}
