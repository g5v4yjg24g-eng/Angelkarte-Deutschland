// Mehr → Fischarten: Liste aller Arten mit Lupe oben rechts; Antippen öffnet das Profil.
import { useState } from 'react';
import { Link } from 'react-router';
import { de } from '../../i18n/de';
import { Page } from '../../design/components/Page';
import { SearchIcon } from '../../design/icons';
import { DEX_SPECIES } from '../../domain/fischdex';
import { filterSpecies, rangeLabel } from '../../domain/speciesProfile';
import { useSpeciesData } from '../../data/speciesProfiles';
import { SpeciesThumb } from './SpeciesPicture';
import styles from './Fischarten.module.css';

const t = de.fischarten;

export function FischartenPage() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const data = useSpeciesData();
  const shown = filterSpecies(DEX_SPECIES, q)
    .slice()
    .sort((a, b) => a.de.localeCompare(b.de, 'de'));
  return (
    <Page
      title={t.title}
      back="/mehr"
      action={
        <button
          type="button"
          className={styles.iconBtn}
          aria-label={t.search}
          aria-pressed={open}
          onClick={() => {
            setOpen((o) => !o);
            if (open) setQ('');
          }}
        >
          <SearchIcon />
        </button>
      }
    >
      {open && (
        <div className={styles.tools}>
          <input
            className={styles.search}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.search}
          />
        </div>
      )}
      <p className={styles.count}>{t.count(shown.length)}</p>
      {shown.length === 0 ? (
        <p className={styles.empty}>{t.noResults}</p>
      ) : (
        <ul className={styles.list}>
          {shown.map((s) => {
            const p = data?.profiles?.items[s.id];
            return (
              <li key={s.id}>
                <Link to={`/mehr/fischarten/${s.id}`} className={styles.row}>
                  <SpeciesThumb id={s.id} name={s.de} photo={data?.photos?.items[s.id]} />
                  <span className={styles.names}>
                    <strong>{s.de}</strong>
                    {s.sci && <span>{s.sci}</span>}
                  </span>
                  {p && <span className={styles.size}>{rangeLabel(p.typicalCm, 'cm')}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
