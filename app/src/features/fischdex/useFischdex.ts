// Fischdex-Stand aus dem Fangbuch (live) und der gemerkte Stand „schon gesehen“ (für die orange Markierung).
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getDb } from '../../data/db';
import { getSetting } from '../../data/settings';
import { dexEntries, type DexEntry } from '../../domain/fischdex';

/** Stündlich neu rechnen: Fänge zählen erst nach einem Tag im Fangbuch */
function useHourTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60 * 60 * 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

export interface FischdexState {
  entries: DexEntry[];
  /** Arten, die beim letzten Öffnen schon da waren; undefined = noch nie geöffnet */
  seen: ReadonlySet<string> | undefined;
}

/** undefined, solange geladen wird */
export function useFischdex(): FischdexState | undefined {
  const now = useHourTick();
  const data = useLiveQuery(async () => {
    const db = getDb();
    const [catches, seen] = await Promise.all([db.catches.toArray(), getSetting('fischdexSeen', db)]);
    return { catches, seen };
  }, []);
  return useMemo(
    () =>
      data && {
        entries: dexEntries(data.catches, now),
        seen: Array.isArray(data.seen) ? new Set(data.seen.filter((x): x is string => typeof x === 'string')) : undefined,
      },
    [data, now],
  );
}
