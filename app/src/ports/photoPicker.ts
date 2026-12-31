// Port für die Fotoauswahl der Geräte-Mediathek. Nur in der iPhone-App verfügbar: Dort öffnet er direkt die
// Mediathek (nativer Fotoauswahl-Dialog), statt dass iOS vorher ein eigenes Menü „Fotomediathek / Foto aufnehmen /
// Dateien auswählen“ zeigt (Wunsch Nutzer 2026-12-31). Im Browser ist `available` false – dort bleibt das Dateifeld.
export interface PhotoPickerProvider {
  available: boolean;
  /** Mehrfachauswahl; Abbrechen oder ein Fehler liefert eine leere Liste */
  pick(): Promise<File[]>;
}

export const NO_PHOTO_PICKER: PhotoPickerProvider = { available: false, pick: () => Promise.resolve([]) };
