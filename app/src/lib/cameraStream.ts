// Zugriff auf die Kamera des Geräts über die Web-Schnittstelle `getUserMedia`. Sie funktioniert in der installierten
// Web-App (Safari) und in der iPhone-App gleich: Die Capacitor-Hülle lässt die Anfrage zu, die Erlaubnis fragt iOS
// selbst (NSCameraUsageDescription). Es wird nur Bild angefragt, nie Ton. Die Regeln dazu stehen in `domain/camera.ts`.
import { captureFileName, captureSize, shouldRetryRelaxed, videoConstraints, type Facing } from '../domain/camera';

export const cameraSupported = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';

/** Öffnet die gewünschte Kamera; fehlt sie oder sind die Wünsche nicht erfüllbar, einmal mit lockeren Wünschen */
export async function openCamera(facing: Facing): Promise<MediaStream> {
  if (!cameraSupported()) throw new DOMException('Keine Kamera-Schnittstelle', 'NotSupportedError');
  try {
    return await navigator.mediaDevices.getUserMedia(videoConstraints(facing));
  } catch (e) {
    if (e instanceof DOMException && shouldRetryRelaxed(e.name))
      return navigator.mediaDevices.getUserMedia(videoConstraints(facing, true));
    throw e;
  }
}

/** Beendet alle Spuren – danach geht die Kamera-Anzeige des Geräts aus */
export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Hält das aktuelle Bild der Vorschau als JPEG fest (unverspiegelt, höchstens 2048 px an der langen Seite) */
export async function grabPhoto(video: HTMLVideoElement): Promise<File> {
  const size = captureSize(video.videoWidth, video.videoHeight);
  if (!size.width) throw new Error('Kamerabild noch nicht bereit');
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kein Zeichenbereich');
  ctx.drawImage(video, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  canvas.width = 0; // Speicher gleich freigeben (iOS hält große Zeichenflächen sonst lange)
  if (!blob) throw new Error('Foto konnte nicht erstellt werden');
  return new File([blob], captureFileName(new Date()), { type: 'image/jpeg' });
}
