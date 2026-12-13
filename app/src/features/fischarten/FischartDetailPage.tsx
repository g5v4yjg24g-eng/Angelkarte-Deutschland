// Profil einer Fischart: Foto im Wasser, Größe, Standplätze im Jahreslauf, Fakten, eigene Fänge, Link zum Angelrecht.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { de } from '../../i18n/de';
import { Page, Section } from '../../design/components/Page';
import { DEX_SPECIES } from '../../domain/fischdex';
import { rangeLabel, seasonOf, SEASONS, type Season } from '../../domain/speciesProfile';
import { useSpeciesData } from '../../data/speciesProfiles';
import { useFischdex } from '../fischdex/useFischdex';
import { SpeciesHero } from './SpeciesPicture';
import { SeasonScene } from './SeasonScene';
import styles from './Fischarten.module.css';

const t = de.fischarten;

export function FischartDetailPage() {
  const { id = '' } = useParams();
  const sp = DEX_SPECIES.find((s) => s.id === id);
  const data = useSpeciesData();
  const dex = useFischdex();
  const [season, setSeason] = useState<Season>(() => seasonOf(new Date()));
  if (!sp) {
    return (
      <Page title={t.title} back="/mehr/fischarten">
        <p className={styles.empty}>{t.notFound}</p>
      </Page>
    );
  }
  const p = data?.profiles?.items[sp.id];
  const mine = dex?.entries.find((e) => e.speciesId === sp.id);
  const info = p?.seasons?.[season];
  return (
    <Page title={sp.de} back="/mehr/fischarten">
      <SpeciesHero id={sp.id} name={sp.de} photo={data?.photos?.items[sp.id]} />
      {sp.sci && <p className={styles.sci}>{sp.sci}</p>}
      {data && !p && <p className={styles.note}>{t.noProfile}</p>}
      {p && (
        <>
          <div className={styles.tiles}>
            <div className={styles.tile}>
              <small>{t.typical}</small>
              <strong>{rangeLabel(p.typicalCm, 'cm')}</strong>
            </div>
            {p.maxCm && (
              <div className={styles.tile}>
                <small>{t.maxSize}</small>
                <strong>{rangeLabel([p.maxCm, p.maxCm], 'cm')}</strong>
              </div>
            )}
            {p.weightKg && (
              <div className={styles.tile}>
                <small>{t.weight}</small>
                <strong>{rangeLabel(p.weightKg, 'kg')}</strong>
              </div>
            )}
          </div>
          <Section title={t.habitat}>
            <ul className={styles.chips}>
              {p.habitat.map((h) => (
                <li key={h} className={styles.chip}>
                  {h}
                </li>
              ))}
            </ul>
          </Section>
          {p.seasons && (
            <Section title={t.seasons}>
              <div className={styles.tabs} role="group" aria-label={t.seasons}>
                {SEASONS.map((s) => (
                  <button key={s} type="button" className={styles.tab} aria-pressed={season === s} onClick={() => setSeason(s)}>
                    {t.seasonNames[s]}
                  </button>
                ))}
              </div>
              {info && (
                <>
                  <SeasonScene scene={p.scene} info={info} label={`${sp.de}: ${t.seasonNames[season]}`} />
                  <p className={styles.text}>{info.text}</p>
                  <ul className={styles.chips}>
                    {info.spots.map((x) => (
                      <li key={x} className={styles.chip}>
                        {x}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Section>
          )}
          <dl className={styles.facts}>
            {p.food && (
              <div>
                <dt>{t.food}</dt>
                <dd>{p.food}</dd>
              </div>
            )}
            {p.spawn && (
              <div>
                <dt>{t.spawn}</dt>
                <dd>{p.spawn}</dd>
              </div>
            )}
            {p.baits && (
              <div>
                <dt>{t.baits}</dt>
                <dd>{p.baits.join(', ')}</dd>
              </div>
            )}
          </dl>
          {!data?.profiles?.reviewed && <p className={styles.note}>{t.rule}</p>}
        </>
      )}
      <div className={styles.mine}>
        <strong>{t.yourCatches}</strong>
        <p className={styles.text}>
          {mine ? `${t.caughtCount(mine.count)}${mine.biggestCm ? ` · ${t.biggest(mine.biggestCm)}` : ''}` : t.notCaught}
        </p>
      </div>
      <Link to="/mehr/recht" className={styles.link}>
        {t.law}
      </Link>
    </Page>
  );
}
