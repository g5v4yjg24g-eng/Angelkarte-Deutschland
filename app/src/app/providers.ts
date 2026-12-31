import { openFreeMap } from '../adapters/openfreemap';
import { openMeteo, openMeteoForecast } from '../adapters/openMeteo';
import { openMeteoGeocoding } from '../adapters/openMeteoGeocoding';
import { staticWaterData } from '../adapters/staticWaterData';
import { brightSkyAlerts } from '../adapters/brightSky';
import { pegelonline } from '../adapters/pegelonline';
import { hygonNrw } from '../adapters/hygonNrw';
import { goatCounter } from '../adapters/goatCounter';
import { WEB_APP_URL } from '../domain/profileLink';
import { supabaseAccount } from '../adapters/supabaseAccount';
import { capacitorPush } from '../adapters/capacitorPush';
import { capacitorPhotoPicker } from '../adapters/capacitorPhotoPicker';
import { capacitorHaptics } from '../adapters/capacitorHaptics';
import { capacitorRoute } from '../adapters/capacitorRoute';
import { capacitorAppLinks } from '../adapters/capacitorAppLinks';
import { capacitorLiveActivity } from '../adapters/capacitorLiveActivity';
import { capacitorReminders } from '../adapters/capacitorReminders';
import { browserLocation } from '../adapters/browserLocation';
import { capacitorLocation } from '../adapters/capacitorLocation';
import { capacitorSignalActions } from '../adapters/capacitorSignalActions';
import type { Providers } from '../ports/providersContext';

/** Zusammenstecken der Anbieter (einzige Stelle, die Adapter kennt). */
export const providers: Providers = {
  basemap: openFreeMap,
  // VITE_WATER_BASE_URL erlaubt externes Hosting (z. B. Objektspeicher); Standard: mit der App ausgeliefert.
  weather: openMeteo(),
  forecast: openMeteoForecast(),
  // Ortssuche im Wetter-Bereich: nur der getippte Suchbegriff geht an Open-Meteo (Freigabe Nutzer 2026-11-20)
  geocoding: openMeteoGeocoding(),
  alerts: brightSkyAlerts(),
  gauges: pegelonline(),
  gaugesNrw: hygonNrw(),
  // Nur im Produktionsbuild und nur mit Code (Repository-Variable GOATCOUNTER_CODE im Pages-Workflow)
  usage: goatCounter(import.meta.env.PROD ? import.meta.env.VITE_GOATCOUNTER_CODE : undefined),
  // Freiwilliges Konto (Supabase-Projekt „Fangpunkt“, EU). Öffentlicher Schlüssel – Schutz über RLS in der Datenbank.
  account: supabaseAccount(
    import.meta.env.VITE_SUPABASE_URL ?? 'https://sgnyymciwnwjgvojptwu.supabase.co',
    import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_OqbYE0xAGayAkr478v3GhQ_43tZhk7j',
    // Links aus den Mails führen auf die Startseite der Web-App; AuthRedirect leitet zur Kontoseite weiter. In der
    // iPhone-App gibt es keine öffentliche Adresse: dort die Web-App (in der App selbst gilt der Code aus der Mail).
    authRedirect(),
  ),
  // Push-Mitteilungen nur in der iPhone-App (Capacitor); im Browser aus
  push: capacitorPush(),
  // Vibration nur in der iPhone-App (Weg 1, Freigabe Nutzer 2026-11-06)
  haptics: capacitorHaptics(),
  // Fotoauswahl öffnet in der iPhone-App direkt die Mediathek (Wunsch Nutzer 2026-12-31)
  photoPicker: capacitorPhotoPicker(),
  // Route auch bei gesperrtem Bildschirm (Weg B, eigenes Swift-Modul) – nur in der iPhone-App
  route: capacitorRoute(),
  // Geteilte Profil-Links öffnen die App direkt (Universal Links, nur iPhone-App)
  links: capacitorAppLinks(),
  // Live Activity der Session auf dem Sperrbildschirm und in der Dynamic Island (nur iPhone-App, ab iOS 16.2)
  liveActivity: capacitorLiveActivity(),
  // Knöpfe „Annehmen“/„Ablehnen“ an Session-Mitteilungen (nur iPhone-App)
  signalActions: capacitorSignalActions(),
  // Standort: in der iPhone-App über CoreLocation (nur eine Abfrage der Erlaubnis), sonst über den Browser
  location: capacitorLocation() ?? browserLocation(),
  // Erinnerungen (ablaufende Angelpapiere) als lokale Mitteilungen – nur iPhone-App
  reminders: capacitorReminders(),
  water: staticWaterData(import.meta.env.VITE_WATER_BASE_URL ?? `${import.meta.env.BASE_URL}data/water/`),
};

function authRedirect(): string | undefined {
  if (typeof location === 'undefined') return undefined;
  if (location.protocol === 'http:' || location.protocol === 'https:')
    return `${location.origin}${import.meta.env.BASE_URL}`;
  return WEB_APP_URL;
}
