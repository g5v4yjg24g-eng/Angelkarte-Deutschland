// Lädt den Fischdex im Hintergrund hoch, damit andere ihn im Profil sehen können – wer genau, entscheidet die eigene
// Einstellung auf dem Server. Nur angemeldet und online, nur wenn etwas Neues dazukommt (Merker je Konto).
// Übertragen werden nur Art und Jahr des ersten Fangs.
import { useEffect, useRef } from 'react';
import { dexUploadEntries, dexUploadKey } from '../../domain/fischdex';
import { useOnline } from '../../lib/useOnline';
import { useProviders } from '../../ports/providersContext';
import { storedUserId } from '../badges/badgeStore';
import { useFischdex } from './useFischdex';

export const DEX_UPLOAD_KEY = 'fangpunkt.fischdexSynced';

const read = () => {
  try {
    return localStorage.getItem(DEX_UPLOAD_KEY);
  } catch {
    return null;
  }
};
const write = (v: string) => {
  try {
    localStorage.setItem(DEX_UPLOAD_KEY, v);
  } catch {
    // Speicher gesperrt: beim nächsten Start erneut (der Server nimmt Doppeltes nicht doppelt)
  }
};

export function DexUpload() {
  const { account } = useProviders();
  const online = useOnline();
  const state = useFischdex();
  const running = useRef(false);
  const me = storedUserId();
  const entries = state ? dexUploadEntries(state.entries) : undefined;
  const key = me && entries && entries.length ? dexUploadKey(me, entries) : undefined;

  useEffect(() => {
    if (!key || !entries || !online || !account.enabled || running.current || read() === key) return;
    running.current = true;
    account
      .setMyDex(entries)
      .then(() => write(key))
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
    // entries hängt vollständig an key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, online, account]);

  return null;
}
