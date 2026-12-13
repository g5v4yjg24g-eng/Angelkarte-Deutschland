// Querschnitt durch das Gewässer: der Fisch steht je Jahreszeit an einer anderen Stelle (schematisch, nicht maßstäblich).
import type { Scene, SeasonInfo } from '../../domain/speciesProfile';
import styles from './Fischarten.module.css';

const W = 320;
const H = 150;

export function SeasonScene({ scene, info, label }: { scene: Scene; info: SeasonInfo; label: string }) {
  const fx = 40 + info.x * (W - 100);
  const fy = 22 + info.y * (H - 60);
  // Grund: See = Mulde, Fluss = flach mit Kante, Meer = abfallend
  const ground =
    scene === 'lake'
      ? `M0 40 Q40 ${H - 20} ${W / 2} ${H - 14} T${W} 40 V${H} H0Z`
      : scene === 'river'
        ? `M0 ${H - 40} L${W * 0.55} ${H - 40} L${W * 0.7} ${H - 20} L${W} ${H - 22} V${H} H0Z`
        : `M0 30 Q${W * 0.4} ${H - 30} ${W} ${H - 12} V${H} H0Z`;
  return (
    <svg className={styles.scene} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <rect width={W} height={H} fill="#bfe6ee" />
      <rect y="0" width={W} height="14" fill="#e9f7fa" />
      <rect y="14" width={W} height={H - 14} fill="#2aa3bd" opacity="0.55" />
      <path d={ground} fill="#8a7a5a" />
      <g className={styles.fishMove} style={{ transform: `translate(${fx}px, ${fy}px)` }}>
        <ellipse cx="0" cy="0" rx="22" ry="9" fill="#e8963a" stroke="#7a4710" strokeWidth="1" />
        <path d="M20 0 L36 -9 L36 9Z" fill="#e8963a" stroke="#7a4710" strokeWidth="1" />
        <circle cx="-13" cy="-2" r="2" fill="#222" />
      </g>
    </svg>
  );
}
