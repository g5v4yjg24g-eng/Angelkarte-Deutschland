// Eine Karte im Fischdex: gefangen (türkise Silhouette, Monat des ersten Fangs), fehlend (gestrichelt, grau) oder
// neu (orange Rand). Mit `onOpen` antippbar (eigene Seite), sonst reine Anzeige (Profil anderer).
import { de } from '../../i18n/de';
import { monthYear, type DexCard } from '../../domain/fischdex';
import { FishArt } from './FishArt';
import styles from './Fischdex.module.css';

const t = de.fischdex;

export function DexTile({
  card,
  note,
  onOpen,
}: {
  card: Pick<DexCard, 'species' | 'isNew'> & { entry?: { firstAt: string } | undefined };
  /** Zeile unter dem Namen statt des Monats, z. B. „seit 2025“ im Profil anderer */
  note?: string;
  onOpen?: () => void;
}) {
  const caught = !!card.entry || !!note;
  const sub = note ?? (card.entry ? monthYear(card.entry.firstAt) : t.openMark);
  const cls = [styles.tile, caught ? '' : styles.missing, card.isNew ? styles.isNew : ''].join(' ');
  const body = (
    <>
      <FishArt speciesId={card.species.id} caught={caught} size={96} />
      <b>{card.species.de}</b>
      <small>
        {sub}
        {card.isNew && <span className="visually-hidden"> ({t.newMark})</span>}
      </small>
    </>
  );
  return onOpen ? (
    <button type="button" className={cls} onClick={onOpen}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
