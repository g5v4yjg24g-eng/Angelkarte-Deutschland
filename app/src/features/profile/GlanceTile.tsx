// Kleine Kachel für Erfolge und Fischdex im Profil (Wunsch Nutzer 2026-12-29, Variante C): Titel, große Zahl,
// Balken und ein paar Mini-Symbole. Mit `to` ist die ganze Kachel ein Link, sonst reine Anzeige (Profil anderer).
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronRightIcon } from '../../design/icons';
import styles from './Glance.module.css';

export function GlanceRow({ children }: { children: ReactNode }) {
  return <div className={styles.row}>{children}</div>;
}

export function GlanceTile({
  id,
  title,
  count,
  total,
  hiddenSuffix,
  to,
  tag,
  tagDetail,
  children,
}: {
  id: string;
  title: string;
  count: number;
  total: number;
  /** nur für Screenreader hinter „n von m“, z. B. „Stufen“ */
  hiddenSuffix: string;
  to?: string;
  /** kleine Markierung neben dem Titel, z. B. „Neu“ */
  tag?: string | undefined;
  /** Zusatz für Screenreader zur Markierung */
  tagDetail?: string | undefined;
  /** Mini-Symbole oder Leerzustand */
  children?: ReactNode;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((count / total) * 100)) : 0;
  const name = to ? (
    <Link to={to} className={styles.link}>
      {title}
    </Link>
  ) : (
    title
  );
  return (
    <section className={styles.tile} aria-labelledby={id}>
      <div className={styles.head}>
        <h2 id={id}>{name}</h2>
        {tag && (
          <span className={styles.tag}>
            <span>{tag}</span>
            {tagDetail && <span className="visually-hidden">: {tagDetail}</span>}
          </span>
        )}
        {to && <ChevronRightIcon className={styles.chevron} size={18} />}
      </div>
      <p className={styles.num}>
        <b>{count}</b>
        <span className={styles.of}> von {total}</span>
        <span className="visually-hidden"> {hiddenSuffix}</span>
      </p>
      <div className={styles.bar} aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className={styles.mini}>{children}</div>
    </section>
  );
}
