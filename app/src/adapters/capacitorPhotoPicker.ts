// Fotoauswahl über Capacitor (nur in der iPhone-App, `chooseFromGallery` = PHPicker, braucht keine Berechtigung).
// Das Plugin wird nur dort geladen. Nie ein Plugin direkt aus einem Promise zurückgeben (Proxy antwortet auf `then`).
import { Capacitor } from '@capacitor/core';
import { NO_PHOTO_PICKER, type PhotoPickerProvider } from '../ports/photoPicker';

/** Datei aus dem Pfad, den das Plugin liefert (`webPath` zeigt auf eine Datei der App) */
async function fileFrom(webPath: string, index: number): Promise<File | undefined> {
  const res = await fetch(webPath);
  if (!res.ok) return undefined;
  const blob = await res.blob();
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `foto-${Date.now()}-${index + 1}.${ext}`, { type: blob.type || 'image/jpeg' });
}

export function capacitorPhotoPicker(): PhotoPickerProvider {
  if (!Capacitor.isNativePlatform()) return NO_PHOTO_PICKER;
  return {
    available: true,
    async pick() {
      try {
        const { camera } = await import('@capacitor/camera').then((m) => ({
          camera: { plugin: m.Camera, photo: m.MediaTypeSelection.Photo },
        }));
        // Qualität unter 100 liefert immer ein JPEG (sonst käme ggf. HEIC)
        const { results } = await camera.plugin.chooseFromGallery({
          mediaType: camera.photo,
          allowMultipleSelection: true,
          limit: 0,
          quality: 95,
        });
        const files = await Promise.all(
          results.map((r, i) => (r.webPath ? fileFrom(r.webPath, i) : undefined)),
        );
        return files.filter((f): f is File => f !== undefined);
      } catch {
        // Abbrechen meldet das Plugin als Fehler
        return [];
      }
    },
  };
}
