import type { CloudDeviceState } from '../domain/cloudBackup';
import { getDb, type FangpunktDB } from './db';

/** Typisierte Einstellungen (DATA_MODEL §5.6). */
export interface Settings {
  lastBackupAt: string;
  backupReminderSnoozedUntil: string;
  persistRequested: boolean;
  /** Wetter zu Fängen laden (sendet gerundete Koordinaten an den Wetterdienst); Standard: an */
  weatherEnabled: boolean;
  /** Standort beim Öffnen der Karte anzeigen (bleibt auf dem Gerät); Standard: an */
  locateOnStart: boolean;
  /** Route laufender Sessions aufzeichnen (bleibt auf dem Gerät); Standard: an */
  trackSessions: boolean;
  /** Anonyme Nutzungszählung (GoatCounter, nur Bereichspfade); Standard: an (Entscheidung Nutzer 2026-10-24) */
  usageCount: boolean;
  /** Vibration bei Speichern, „Gefällt mir“ und Wischen über die Leiste (nur iPhone-App); Standard: an */
  haptics: boolean;
  /** Nach 5 Stunden fragen, ob man noch angelt (Mitteilung, nur iPhone-App); Standard: an */
  sessionCheck: boolean;
  /** Live Activity der Session auf dem Sperrbildschirm (nur iPhone-App); Standard: an */
  liveActivity: boolean;
  /** Gewässername auf dem Sperrbildschirm zeigen (sichtbar für jeden, der das Handy sieht); Standard: an */
  liveActivityTitle: boolean;
  /** Erreichte Erfolgs-Stufen (Schlüssel → Datum); Variante A: werden nie entfernt */
  achievements: Record<string, string>;
  /** Neu erreichte, noch nicht angesehene Stufen (bis die Erfolge-Übersicht geöffnet wird) */
  achievementsNew: string[];
  /** Fischdex: Arten, die beim letzten Öffnen schon da waren (alles andere gilt als neu); fehlt = noch nie geöffnet */
  fischdexSeen: string[];
  /** ID des zuletzt gesehenen Neuigkeiten-Eintrags (Fenster „Neu in Fangpunkt“) */
  lastSeenChangelog: string;
  /** Stand der Anleitung (GUIDE_VERSION), den die Person schon gesehen oder übersprungen hat */
  guideSeen: number;
  /** Wann vor einem Angeltermin erinnert wird (nur iPhone-App): 'day' = 1 Tag, 'h3' = 3 Stunden, 'h1' = 1 Stunde vorher; fehlt = nur 1 Stunde */
  tripReminders: string[];
  /** Cloud-Sicherung je Konto-ID: Zustimmung, Stand dieses Geräts (nicht Teil der Sicherung) */
  cloudBackup: Record<string, CloudDeviceState>;
}

export async function getSetting<K extends keyof Settings>(
  key: K,
  db: FangpunktDB = getDb(),
): Promise<Settings[K] | undefined> {
  return (await db.settings.get(key))?.value as Settings[K] | undefined;
}
export async function setSetting<K extends keyof Settings>(
  key: K,
  value: Settings[K],
  db: FangpunktDB = getDb(),
) {
  await db.settings.put({ key, value });
}
