// Foto bearbeiten (Wunsch Nutzer 2026-12-29): Vollbild-Fenster mit fünf Werkzeugen – Zuschneiden, Ausschnitt
// (Zentrierung), Drehen, Anpassen, Filter. Verschieben mit dem Finger, zoomen mit zwei Fingern, Mausrad oder Regler.
// Rechnung rein in domain/photoEdit.ts und domain/colorAdjust.ts, Zeichnen in lib/renderEdit.ts.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import { de } from '../../i18n/de';
import { usePromptBlock } from '../trips/promptBlock';
import { CloseIcon, CropIcon, FilterIcon, FlipIcon, RotateIcon, SlidersIcon, TargetIcon } from '../../design/icons';
import { FILTER_IDS, type FilterId } from '../../domain/colorAdjust';
import {
  centered,
  DEFAULT_EDIT,
  MAX_FINE,
  MAX_ZOOM,
  panBy,
  setFine,
  setZoom,
  toggleFlip,
  turn,
  type CropKind,
  type EditState,
} from '../../domain/photoEdit';
import type { ProcessedPhoto } from '../../lib/processPhoto';
import { aspectOf, exportPhoto, loadEditSource, renderEdit, type EditSource } from '../../lib/renderEdit';
import styles from './PhotoEditor.module.css';

const t = de.profile.photoEdit;
type Tool = 'crop' | 'center' | 'rotate' | 'adjust' | 'filter';
const TOOLS: { id: Tool; icon: typeof CropIcon }[] = [
  { id: 'crop', icon: CropIcon },
  { id: 'center', icon: TargetIcon },
  { id: 'rotate', icon: RotateIcon },
  { id: 'adjust', icon: SlidersIcon },
  { id: 'filter', icon: FilterIcon },
];
const PREVIEW_EDGE = 900;
const KEY_STEP = 12;

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className={styles.slider}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output>
        {value > 0 && min < 0 ? '+' : ''}
        {Number.isInteger(value) ? value : value.toFixed(1)}
        {unit}
      </output>
    </label>
  );
}

function FilterThumb({ src, state, filter }: { src: EditSource; state: EditState; filter: FilterId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) renderEdit(ref.current, src, { ...state, filter, filterStrength: 100 }, 96);
  }, [src, state, filter]);
  return <canvas ref={ref} className={styles.filterThumb} aria-hidden="true" />;
}

export function PhotoEditor({
  source,
  initial,
  onDone,
  onCancel,
}: {
  /** das unbearbeitete Foto (nie das schon bearbeitete – so lässt sich alles wieder ändern) */
  source: Blob;
  initial?: EditState | undefined;
  onDone: (photo: ProcessedPhoto, state: EditState) => void;
  onCancel: () => void;
}) {
  usePromptBlock();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [src, setSrc] = useState<EditSource>();
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<EditState>(initial ?? DEFAULT_EDIT);
  const [tool, setTool] = useState<Tool>('crop');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, []);

  useEffect(() => {
    let live = true;
    let loaded: EditSource | undefined;
    loadEditSource(source)
      .then((s) => {
        loaded = s;
        if (live) setSrc(s);
        else s.image.close();
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      loaded?.image.close();
    };
  }, [source]);

  // Vorschau zeichnen (höchstens einmal je Bild)
  useEffect(() => {
    if (!src) return;
    const id = requestAnimationFrame(() => {
      if (canvasRef.current) renderEdit(canvasRef.current, src, state, PREVIEW_EDGE);
    });
    return () => cancelAnimationFrame(id);
  }, [src, state]);

  /** Rahmengröße in Ausgabepunkten der Vorschau (für Verschieben und Zoom) */
  const frame = () => {
    const c = canvasRef.current;
    return { w: c?.width ?? 1, h: c?.height ?? 1, css: c?.clientWidth || 1 };
  };
  const update = (fn: (s: EditState, f: { w: number; h: number }) => EditState) => {
    if (!src) return;
    setState((s) => {
      const f = frame();
      return fn(s, f);
    });
  };

  // Zeiger: ein Finger/Maus verschiebt, zwei Finger zoomen
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | undefined>(undefined);
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: state.zoom };
    }
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !src) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const f = frame();
    const k = f.w / f.css;
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const ratio = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / pinch.current.dist;
      const zoom = pinch.current.zoom * ratio;
      update((s, fr) => setZoom(s, zoom, src.width, src.height, fr.w, fr.h));
    } else if (pointers.current.size === 1) {
      const dx = (e.clientX - prev.x) * k;
      const dy = (e.clientY - prev.y) * k;
      update((s, fr) => panBy(s, dx, dy, src.width, src.height, fr.w, fr.h));
    }
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = undefined;
  };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!src) return;
    const z = state.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08);
    update((s, fr) => setZoom(s, z, src.width, src.height, fr.w, fr.h));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!src) return;
    const move = (dx: number, dy: number) => {
      e.preventDefault();
      update((s, fr) => panBy(s, dx, dy, src.width, src.height, fr.w, fr.h));
    };
    if (e.key === 'ArrowLeft') move(KEY_STEP, 0);
    else if (e.key === 'ArrowRight') move(-KEY_STEP, 0);
    else if (e.key === 'ArrowUp') move(0, KEY_STEP);
    else if (e.key === 'ArrowDown') move(0, -KEY_STEP);
    else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      update((s, fr) => setZoom(s, s.zoom * 1.1, src.width, src.height, fr.w, fr.h));
    } else if (e.key === '-') {
      e.preventDefault();
      update((s, fr) => setZoom(s, s.zoom / 1.1, src.width, src.height, fr.w, fr.h));
    }
  };

  const setCrop = (crop: CropKind) =>
    src &&
    setState((s) => {
      const next = { ...s, crop };
      const a = aspectOf(src, next);
      const w = a >= 1 ? PREVIEW_EDGE : Math.round(PREVIEW_EDGE * a);
      const h = a >= 1 ? Math.round(PREVIEW_EDGE / a) : PREVIEW_EDGE;
      return setZoom(centered(next), next.zoom, src.width, src.height, w, h);
    });

  const done = async () => {
    if (!src || busy) return;
    setBusy(true);
    setError(false);
    try {
      onDone(await exportPhoto(src, state), state);
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const geometryKey = useMemo(
    () => JSON.stringify([state.crop, state.zoom, state.cx, state.cy, state.quarter, state.fine, state.flip]),
    [state.crop, state.zoom, state.cx, state.cy, state.quarter, state.fine, state.flip],
  );
  // Vorschaubilder der Filter nur bei geänderter Geometrie neu zeichnen
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const thumbState = useMemo(() => ({ ...state, filter: 'none' as FilterId }), [geometryKey]);

  const zoomNow = (z: number) =>
    src && update((s, fr) => setZoom(s, z, src.width, src.height, fr.w, fr.h));

  return (
    <dialog
      ref={dialogRef}
      className={styles.editor}
      aria-label={t.label}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <header className={styles.top}>
        <button type="button" className={styles.round} onClick={onCancel} aria-label={t.close}>
          <CloseIcon size={22} />
        </button>
        <h2>{t.title}</h2>
        <button type="button" className={styles.text} onClick={() => setState(DEFAULT_EDIT)} disabled={!src}>
          {t.reset}
        </button>
        <button type="button" className={`${styles.text} ${styles.primary}`} onClick={() => void done()} disabled={!src || busy}>
          {busy ? t.working : t.done}
        </button>
      </header>

      <div
        className={styles.stage}
        tabIndex={0}
        role="group"
        aria-label={t.stage}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        onKeyDown={onKey}
      >
        {failed ? (
          <p role="alert">{t.readError}</p>
        ) : !src ? (
          <p role="status">{t.loading}</p>
        ) : (
          <div className={styles.canvasBox} style={{ '--ar': aspectOf(src, state) } as React.CSSProperties}>
            <canvas ref={canvasRef} className={styles.canvas} />
            {(tool === 'crop' || tool === 'center' || tool === 'rotate') && <span className={styles.grid} aria-hidden="true" />}
          </div>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {t.saveError}
        </p>
      )}

      <div className={styles.panel}>
        {src && tool === 'crop' && (
          <div className={styles.chips}>
            {(['feed', 'square', 'wide', 'original'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={styles.chip}
                aria-pressed={state.crop === k}
                onClick={() => setCrop(k)}
              >
                {t.crop[k]}
              </button>
            ))}
          </div>
        )}
        {src && tool === 'center' && (
          <>
            <Slider label={t.zoom} value={Math.round(state.zoom * 100) / 100} min={1} max={MAX_ZOOM} step={0.01} unit="×" onChange={zoomNow} />
            <div className={styles.chips}>
              <button type="button" className={styles.chip} onClick={() => setState((s) => centered(s))}>
                <TargetIcon size={18} /> {t.center}
              </button>
            </div>
          </>
        )}
        {src && tool === 'rotate' && (
          <>
            <Slider
              label={t.fine}
              value={state.fine}
              min={-MAX_FINE}
              max={MAX_FINE}
              step={0.5}
              unit="°"
              onChange={(v) => update((s, fr) => setFine(s, v, src.width, src.height, fr.w, fr.h))}
            />
            <div className={styles.chips}>
              <button type="button" className={styles.chip} onClick={() => setState((s) => turn(s, -1))}>
                <RotateIcon size={18} style={{ transform: 'scaleX(-1)' }} /> {t.turnLeft}
              </button>
              <button type="button" className={styles.chip} onClick={() => setState((s) => turn(s, 1))}>
                <RotateIcon size={18} /> {t.turnRight}
              </button>
              <button type="button" className={styles.chip} aria-pressed={state.flip} onClick={() => setState((s) => toggleFlip(s))}>
                <FlipIcon size={18} /> {t.flip}
              </button>
            </div>
          </>
        )}
        {src && tool === 'adjust' &&
          (['brightness', 'contrast', 'saturation', 'warmth'] as const).map((k) => (
            <Slider
              key={k}
              label={t[k]}
              value={state.adjust[k]}
              min={-100}
              max={100}
              onChange={(v) => setState((s) => ({ ...s, adjust: { ...s.adjust, [k]: v } }))}
            />
          ))}
        {src && tool === 'filter' && (
          <>
            <ul className={styles.filters}>
              {FILTER_IDS.map((f) => (
                <li key={f}>
                  <button
                    type="button"
                    className={styles.filterBtn}
                    aria-pressed={state.filter === f}
                    onClick={() => setState((s) => ({ ...s, filter: f }))}
                  >
                    <FilterThumb src={src} state={thumbState} filter={f} />
                    <span>{t.filters[f]}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Slider
              label={t.strength}
              value={state.filterStrength}
              min={0}
              max={100}
              onChange={(v) => setState((s) => ({ ...s, filterStrength: v }))}
            />
          </>
        )}
      </div>

      <nav className={styles.tools} aria-label={t.tools}>
        {TOOLS.map(({ id, icon: Icon }) => (
          <button key={id} type="button" className={styles.tool} aria-pressed={tool === id} onClick={() => setTool(id)}>
            <Icon size={22} />
            <span>{t.tool[id]}</span>
          </button>
        ))}
      </nav>
    </dialog>
  );
}

