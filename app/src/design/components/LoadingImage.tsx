// Foto mit Ladeanzeige (Wunsch Nutzer 2026-12-30, wie Instagram): solange das Bild lädt, liegt eine verschwommene Fläche
// mit einem Ring darüber, der sich langsam füllt, und dem Fisch aus dem Logo in der Mitte. Der Ring zeigt keinen
// echten Ladestand (ein <img> meldet keinen), sondern füllt sich in fester Zeit; ist das Bild da, blendet alles aus.
// Gibt ein Fragment zurück: `img` bleibt für das Layout des Aufrufers (absolut oder Block) unverändert,
// der Elternteil muss `position: relative` haben.
import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import fish from '../brand/fish.json';
import styles from './LoadingImage.module.css';

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'onLoad' | 'onError'> & {
  /** kleine Fläche (Raster): kleinerer Ring */
  small?: boolean;
};

const EXIT_MS = 320;

export function LoadingImage({ small, className, ...img }: Props) {
  const ref = useRef<HTMLImageElement>(null);
  // schon im Zwischenspeicher: keine Anzeige
  const [phase, setPhase] = useState<'loading' | 'leaving' | 'done'>('loading');

  useEffect(() => {
    const el = ref.current;
    if (el?.complete && el.naturalWidth > 0) {
      const id = window.setTimeout(() => setPhase('done'), 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [img.src]);

  const finish = () => {
    setPhase((p) => (p === 'loading' ? 'leaving' : p));
    window.setTimeout(() => setPhase('done'), EXIT_MS);
  };

  const c = fish.colors;
  return (
    <>
      <img
        ref={ref}
        {...img}
        alt={img.alt ?? ''}
        className={[className ?? '', phase === 'loading' ? styles.hidden : styles.shown].join(' ')}
        onLoad={finish}
        onError={() => setPhase('done')}
      />
      {phase !== 'done' && (
        <span
          className={[styles.overlay, phase === 'leaving' ? styles.leaving : '', small ? styles.small : ''].join(' ')}
          aria-hidden="true"
        >
          <span className={styles.blur} aria-hidden="true" />
          <svg className={styles.ring} viewBox="0 0 84 84" aria-hidden="true" focusable="false">
            <circle cx="42" cy="42" r="38" fill="rgb(5 12 16 / 0.35)" />
            <circle cx="42" cy="42" r="38" fill="none" stroke="rgb(255 255 255 / 0.25)" strokeWidth="3.5" />
            <circle className={styles.arc} cx="42" cy="42" r="38" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
            <g transform="translate(42 42) scale(.42)">
              <g className={styles.swim}>
                <g transform="translate(-50 -50)">
                  <path className={styles.tail} d={fish.tail} fill={c.fish} />
                  <path d={fish.body} fill={c.fish} />
                  {fish.fins.map((d) => (
                    <path key={d} d={d} fill={c.fish} />
                  ))}
                  <path d={fish.gill} fill="none" stroke={c.deep} strokeWidth="2.4" strokeLinecap="round" />
                  <circle cx={fish.eye.cx} cy={fish.eye.cy} r={fish.eye.r} fill={c.eye} />
                </g>
              </g>
            </g>
          </svg>
        </span>
      )}
    </>
  );
}
