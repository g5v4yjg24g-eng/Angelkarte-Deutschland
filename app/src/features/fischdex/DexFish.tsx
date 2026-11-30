// Marken-Fisch als Silhouette (Marken-Master fish.json) – für gefangene Arten türkis, für fehlende grau.
import fish from '../../design/brand/fish.json';

export function DexFish({ caught, size = 56 }: { caught: boolean; size?: number }) {
  const color = caught ? 'var(--color-primary)' : 'var(--color-text-muted)';
  return (
    <svg
      viewBox="8 22 84 56"
      width={size}
      height={(size * 56) / 84}
      aria-hidden="true"
      focusable="false"
      fill={color}
      opacity={caught ? 1 : 0.45}
    >
      <path d={fish.tail} />
      <path d={fish.body} />
      {fish.fins.map((d) => (
        <path key={d} d={d} />
      ))}
      <circle cx={fish.eye.cx} cy={fish.eye.cy} r={fish.eye.r} fill="var(--color-surface)" />
    </svg>
  );
}
