// Fischdex im eigenen Profil: Stand und die letzten Arten, „Alle ansehen“ führt in die Fangbuch-Seite.
import { Link } from 'react-router';
import { de } from '../../i18n/de';
import { dexCards } from '../../domain/fischdex';
import { DexCardView } from './DexCardView';
import { useFischdex } from './useFischdex';
import styles from './Fischdex.module.css';

const t = de.fischdex;

export function ProfileFischdex() {
  const state = useFischdex();
  if (!state) return null;
  const caught = dexCards(state.entries, undefined, 'caught').slice(0, 6);
  return (
    <DexCardView
      id="profile-fischdex"
      count={state.entries.length}
      tiles={caught.map((card) => ({ card }))}
      empty={t.profileEmpty}
      action={
        <Link to="/fangbuch/fischdex" className={styles.more}>
          {t.showAll}
        </Link>
      }
    />
  );
}
