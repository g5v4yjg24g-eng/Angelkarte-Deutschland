// Erfolge und Fischdex im Profil als zwei kleine Kacheln nebeneinander (Wunsch Nutzer 2026-12-29).
import { de } from '../../i18n/de';
import {
  bestTier,
  FAMILIES,
  FIRST_KEY,
  headline,
  TIERS,
  TOTAL_STEPS,
  unlockedCount,
  type Tier,
  type Unlocked,
} from '../../domain/achievements';
import { DEX_TOTAL, dexCards, type RemoteDexEntry } from '../../domain/fischdex';
import { speciesById } from '../../domain/species';
import { AchievementBadge } from '../achievements/AchievementBadge';
import { useAchievements } from '../achievements/useAchievements';
import { FishArt } from '../fischdex/FishArt';
import { useFischdex } from '../fischdex/useFischdex';
import { GlanceRow, GlanceTile } from './GlanceTile';
import styles from './Glance.module.css';

const ta = de.achievements;
const td = de.fischdex;

/** die höchsten erreichten Abzeichen (Gold vor Silber vor Bronze, dann „Erster Fang“) */
function topBadges(u: Unlocked, max: number) {
  const list = FAMILIES.flatMap((f) => {
    const tier = bestTier(u, f.id);
    return tier ? [{ f, tier, rank: TIERS.indexOf(tier) + 1 }] : [];
  }).sort((a, b) => b.rank - a.rank);
  const first = u[FIRST_KEY] ? 1 : 0;
  return { first: first === 1 && list.length < max, list: list.slice(0, first && list.length < max ? max - 1 : max) };
}

export function AchievementsTile({ unlocked, to, fresh }: { unlocked: Unlocked; to?: string; fresh?: readonly string[] }) {
  const { first, list } = topBadges(unlocked, 3);
  const h = fresh && fresh.length ? headline(fresh) : undefined;
  const detail = h
    ? (h.family === 'first' ? ta.first.name : ta.newTierShort(ta.families[h.family].name, ta.tiers[h.tier ?? 'bronze'])) +
      (fresh && fresh.length > 1 ? ta.andMore(fresh.length - 1) : '')
    : undefined;
  return (
    <GlanceTile
      id={to ? 'profile-achievements' : 'user-achievements'}
      title={ta.title}
      count={unlockedCount(unlocked)}
      total={TOTAL_STEPS}
      hiddenSuffix={ta.stepsLabel}
      {...(to ? { to } : {})}
      tag={h ? ta.newTag : undefined}
      tagDetail={detail}
    >
      {first && <AchievementBadge kind="first" tier="start" size={32} label={ta.first.name} />}
      {list.map(({ f, tier }) => (
        <AchievementBadge
          key={f.id}
          kind={f.id}
          tier={tier as Tier}
          size={32}
          label={`${ta.families[f.id].name}: ${ta.tiers[tier]}`}
        />
      ))}
    </GlanceTile>
  );
}

function Fish({ id, name }: { id: string; name: string }) {
  return (
    <span title={name}>
      <FishArt speciesId={id} caught size={44} />
      <span className="visually-hidden">{name}</span>
    </span>
  );
}

export function DexTileView({
  speciesIds,
  count,
  to,
}: {
  speciesIds: readonly string[];
  count: number;
  to?: string;
}) {
  const names = speciesIds.flatMap((id) => {
    const s = speciesById(id);
    return s ? [{ id, name: s.de }] : [];
  });
  return (
    <GlanceTile
      id={to ? 'profile-fischdex' : 'user-fischdex'}
      title={td.title}
      count={count}
      total={DEX_TOTAL}
      hiddenSuffix={td.speciesCaught}
      {...(to ? { to } : {})}
    >
      {names.length === 0 ? (
        <span className={styles.empty}>{td.profileEmpty}</span>
      ) : (
        names.map((n) => <Fish key={n.id} id={n.id} name={n.name} />)
      )}
    </GlanceTile>
  );
}

/** Eigenes Profil: beide Kacheln aus dem Fangbuch */
export function ProfileGlance() {
  const ach = useAchievements();
  const dex = useFischdex();
  if (!ach || !dex) return null;
  const latest = dexCards(dex.entries, undefined, 'caught')
    .slice(0, 3)
    .map((c) => c.species.id);
  return (
    <GlanceRow>
      <AchievementsTile unlocked={ach.unlocked ?? {}} to="/profil/erfolge" fresh={ach.fresh} />
      <DexTileView speciesIds={latest} count={dex.entries.length} to="/fangbuch/fischdex" />
    </GlanceRow>
  );
}

/** Profil anderer: nur was freigegeben ist, ohne Link */
export function RemoteGlance({
  unlocked,
  dex,
}: {
  unlocked: Unlocked | undefined;
  dex: readonly RemoteDexEntry[] | undefined;
}) {
  if (!unlocked && !dex) return null;
  return (
    <GlanceRow>
      {unlocked && <AchievementsTile unlocked={unlocked} />}
      {dex && <DexTileView speciesIds={dex.slice(0, 3).map((e) => e.speciesId)} count={dex.length} />}
    </GlanceRow>
  );
}
