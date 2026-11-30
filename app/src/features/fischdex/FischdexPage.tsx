// Fischdex (Wunsch Nutzer 2026-11-29): Album aller Arten im Fangbuch. Gefangene Arten zuerst, dann die fehlenden.
// Eine Art antippen zeigt Details (nur für dich). Beim Öffnen wird der Stand gemerkt; was seitdem neu ist, hat
// einen orangen Rand.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { de } from '../../i18n/de';
import { Page } from '../../design/components/Page';
import { EmptyState } from '../../design/components/EmptyState';
import { SegmentedControl } from '../../design/components/SegmentedControl';
import { Sheet } from '../../design/components/Sheet';
import { getDb } from '../../data/db';
import { setSetting } from '../../data/settings';
import { DEX_TOTAL, dexCards, monthYear, type DexCard, type DexFilter } from '../../domain/fischdex';
import { CatchbookTabs } from '../catches/CatchbookTabs';
import { DexFish } from './DexFish';
import { FishArt } from './FishArt';
import { DexTile } from './DexTile';
import { useFischdex } from './useFischdex';
import styles from './Fischdex.module.css';

const t = de.fischdex;
const FILTERS = (['all', 'caught', 'missing'] as const).map((value) => ({ value, label: t.filters[value] }));

export function FischdexPage() {
  const state = useFischdex();
  const [filter, setFilter] = useState<DexFilter>('all');
  const [open, setOpen] = useState<DexCard>();
  // Stand dieses Besuchs: was beim Öffnen neu war, bleibt markiert, bis die Seite wieder geöffnet wird
  const [seenAtOpen, setSeenAtOpen] = useState<ReadonlySet<string> | undefined | null>(null);

  // Beim allerersten Öffnen ist nichts „neu“ (alles war schon da)
  if (state && seenAtOpen === null) setSeenAtOpen(state.seen ?? new Set(state.entries.map((e) => e.speciesId)));
  const known = state?.entries.map((e) => e.speciesId).join(',');
  const opened = seenAtOpen !== null;
  useEffect(() => {
    if (!opened || known === undefined) return;
    void setSetting('fischdexSeen', known ? known.split(',') : [], getDb());
  }, [opened, known]);

  if (!state || seenAtOpen === null)
    return (
      <Page title={de.nav.catches}>
        <CatchbookTabs />
      </Page>
    );

  const cards = dexCards(state.entries, seenAtOpen, filter);
  const count = state.entries.length;
  return (
    <Page title={de.nav.catches}>
      <CatchbookTabs />
      <div className={styles.page}>
        <div className={styles.hero}>
          <b>{t.count(count, DEX_TOTAL)}</b>
          <span className="muted">{t.speciesCaught}</span>
        </div>
        <div className={styles.bar} role="img" aria-label={t.countLabel(count, DEX_TOTAL)}>
          <i style={{ width: `${Math.round((count / DEX_TOTAL) * 100)}%` }} />
        </div>
        <SegmentedControl label={t.filterLabel} options={FILTERS} value={filter} onChange={setFilter} />
        {cards.length === 0 ? (
          <EmptyState
            icon={<DexFish caught={false} size={48} />}
            title={filter === 'caught' ? t.emptyCaught : t.emptyMissing}
          >
            {filter === 'caught' ? t.emptyCaughtText : t.emptyMissingText}
          </EmptyState>
        ) : (
          <ul className={styles.grid} aria-label={t.gridLabel}>
            {cards.map((c) => (
              <li key={c.species.id}>
                <DexTile card={c} onOpen={() => setOpen(c)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <Sheet open={!!open} title={open?.species.de ?? ''} onClose={() => setOpen(undefined)}>
        {open && (
          <div className={styles.sheetBody}>
            <div className={styles.sheetArt}>
              <FishArt speciesId={open.species.id} caught={!!open.entry} size={240} />
            </div>
            {open.species.sci && <p className={styles.sci}>{open.species.sci}</p>}
            {open.entry ? (
              <>
                <dl className={styles.facts}>
                  <div>
                    <dt>{t.firstCatch}</dt>
                    <dd>{monthYear(open.entry.firstAt)}</dd>
                  </div>
                  {open.entry.firstWater && (
                    <div>
                      <dt>{t.water}</dt>
                      <dd>{open.entry.firstWater}</dd>
                    </div>
                  )}
                  <div>
                    <dt>{t.catches}</dt>
                    <dd>{open.entry.count}</dd>
                  </div>
                  {open.entry.biggestCm !== undefined && (
                    <div>
                      <dt>{t.biggest}</dt>
                      <dd>{t.cm(open.entry.biggestCm)}</dd>
                    </div>
                  )}
                </dl>
                <Link to={`/fangbuch/${open.entry.firstCatchId}`}>{t.showFirst}</Link>
              </>
            ) : (
              <p className="muted">{t.notCaught}</p>
            )}
          </div>
        )}
      </Sheet>
    </Page>
  );
}
