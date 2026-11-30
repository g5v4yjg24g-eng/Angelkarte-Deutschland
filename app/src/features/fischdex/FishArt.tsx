// Bild einer Art im Fischdex: eigene Zeichnung aus `drawFish`. Gefangen = in Farbe, fehlend = graue Silhouette.
import { useId } from 'react';
import { drawFish, FISH_VIEWBOX, type Shape } from '../../domain/fishArt';
import { fishSpecOf } from '../../domain/fishArtSpecs';
import { DexFish } from './DexFish';
import styles from './Fischdex.module.css';

function Part({ s, clip }: { s: Shape; clip: string }) {
  const common = { opacity: s.op, clipPath: s.clip ? `url(#${clip})` : undefined };
  if (s.kind === 'ellipse')
    return <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={s.fill} stroke={s.stroke} strokeWidth={s.sw} {...common} />;
  return <path d={s.d} fill={s.fill ?? 'none'} stroke={s.stroke} strokeWidth={s.sw} strokeLinecap="round" {...common} />;
}

export function FishArt({ speciesId, caught, size = 96 }: { speciesId: string; caught: boolean; size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const spec = fishSpecOf(speciesId);
  if (!spec) return <DexFish caught={caught} size={Math.round(size * 0.55)} />;
  const d = drawFish(speciesId, spec);
  const gid = `fg${uid}`;
  const cid = `fc${uid}`;
  const sid = `fs${uid}`;
  const pid = `fp${uid}`;
  const bodyAt = d.shapes.findIndex((s) => s.kind === 'path' && s.d === d.bodyPath);
  const sheenAt = d.shapes.findIndex((s, i) => i > bodyAt && !('clip' in s && s.clip));
  return (
    <svg
      className={caught ? styles.art : `${styles.art} ${styles.artMissing}`}
      viewBox={d.viewBox}
      width={size}
      height={(size * FISH_VIEWBOX.h) / FISH_VIEWBOX.w}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          {d.stops.map((st) => (
            <stop key={st.at} offset={st.at} stopColor={st.color} />
          ))}
        </linearGradient>
        <linearGradient id={sid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={cid}>
          <path d={d.bodyPath} />
        </clipPath>
        <pattern id={pid} width="7" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 3Q3.5-1 7 3M3.5 6Q7 2 10.5 6M-3.5 6Q0 2 3.5 6" fill="none" stroke="#000" strokeOpacity="0.17" strokeWidth="0.6" />
        </pattern>
      </defs>
      {d.shapes.map((s, i) => (
        <g key={i}>
          {i === bodyAt && (
            <>
              <path d={d.bodyPath} fill={`url(#${gid})`} />
              {d.scales && <path d={d.bodyPath} fill={`url(#${pid})`} />}
            </>
          )}
          {i === sheenAt && <path d={d.bodyPath} fill={`url(#${sid})`} />}
          <Part s={s} clip={cid} />
        </g>
      ))}
    </svg>
  );
}
