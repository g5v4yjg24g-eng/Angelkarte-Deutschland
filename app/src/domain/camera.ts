// Regeln für die eigene Kameraansicht (Beitrag erstellen): welche Kamera, welche Anfrage an das Gerät, wie ein
// Fehler einzuordnen ist und wie groß das Foto wird. Rein – der Zugriff auf das Gerät liegt in `lib/cameraStream.ts`.

export type Facing = 'environment' | 'user';

/** Rückkamera ist der Start, Umschalten wechselt zwischen beiden */
export const START_FACING: Facing = 'environment';
export const nextFacing = (f: Facing): Facing => (f === 'user' ? 'environment' : 'user');

/** Die Vorschau der Frontkamera ist gespiegelt wie ein Spiegel; das gespeicherte Foto bleibt unverspiegelt */
export const isMirrored = (f: Facing): boolean => f === 'user';

/** Längste Seite des aufgenommenen Fotos – danach übernimmt `processPhoto` das Verkleinern und Neu-Kodieren */
export const CAPTURE_MAX_SIDE = 2048;

/** Anfrage an `getUserMedia`: nur Bild (nie Ton), bevorzugte Kamera, hohe Auflösung als Wunsch */
export function videoConstraints(facing: Facing, relaxed = false): MediaStreamConstraints {
  return relaxed
    ? { video: true, audio: false }
    : { video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false };
}

export type CameraErrorKind = 'denied' | 'none' | 'busy' | 'unsupported' | 'other';

/** Fehlername des Geräts → Art des Problems (bestimmt Text und angebotene Auswege) */
export function cameraErrorKind(name: string | undefined): CameraErrorKind {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'none';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy';
    case 'TypeError':
    case 'NotSupportedError':
      return 'unsupported';
    default:
      return 'other';
  }
}

/** Nur wenn die gewünschte Kamera fehlt oder die Wünsche nicht erfüllbar sind, lohnt ein zweiter, lockerer Versuch */
export const shouldRetryRelaxed = (name: string | undefined): boolean =>
  name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError';

/** Größe des Fotos: längste Seite höchstens `max`, Seitenverhältnis bleibt, nie 0 */
export function captureSize(width: number, height: number, max = CAPTURE_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** „foto-20261228-143005.jpg“ (UTC, ohne Sonderzeichen) */
export function captureFileName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const d = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}`;
  const t = `${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  return `foto-${d}-${t}.jpg`;
}
