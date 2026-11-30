// Fischdex im Profil anderer: nur wenn freigegeben; zeigt Art und Jahr des ersten Fangs, sonst nichts.
import { de } from '../../i18n/de';
import { speciesById } from '../../domain/species';
import type { RemoteDexEntry } from '../../domain/fischdex';
import { DexCardView } from './DexCardView';

const t = de.fischdex;

export function RemoteFischdex({ entries }: { entries: readonly RemoteDexEntry[] }) {
  const tiles = entries.slice(0, 6).flatMap((e) => {
    const species = speciesById(e.speciesId);
    return species ? [{ card: { species, isNew: false }, note: t.since(e.year) }] : [];
  });
  return <DexCardView id="user-fischdex" count={entries.length} tiles={tiles} empty={t.other.empty} />;
}
