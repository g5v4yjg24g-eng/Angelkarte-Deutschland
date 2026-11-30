// Karte im Profil (eigenes und fremdes): Stand, Balken und die zuletzt gefangenen Arten. Reine Anzeige.
import type { ReactNode } from 'react';
import { de } from '../../i18n/de';
import { DEX_TOTAL, type DexCard } from '../../domain/fischdex';
import { DexTile } from './DexTile';
import styles from './Fischdex.module.css';

const t = de.fischdex;

export function DexCardView({
  id,
  count,
  tiles,
  action,
  empty,
}: {
  id: string;
  count: number;
  tiles: { card: Pick<DexCard, 'species' | 'isNew'> & { entry?: { firstAt: string } | undefined }; note?: string }[];
  /** rechts neben der Überschrift, z. B. „Alle ansehen“ */
  action?: ReactNode;
  empty: string;
}) {
  return (
    <section className={styles.card} aria-labelledby={id}>
      <div className={styles.cardHead}>
        <h2 id={id}>
          {t.title} <span className="muted">· {t.count(count, DEX_TOTAL)}</span>
        </h2>
        {action}
      </div>
      <div
        className={styles.bar}
        role="img"
        aria-label={t.countLabel(count, DEX_TOTAL)}
      >
        <i style={{ width: `${Math.round((count / DEX_TOTAL) * 100)}%` }} />
      </div>
      {tiles.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className={styles.grid}>
          {tiles.map((x) => (
            <li key={x.card.species.id}>
              <DexTile card={x.card} {...(x.note ? { note: x.note } : {})} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
