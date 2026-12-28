import { describe, expect, it } from 'vitest';
import {
  captureFileName,
  captureSize,
  cameraErrorKind,
  isMirrored,
  nextFacing,
  shouldRetryRelaxed,
  START_FACING,
  videoConstraints,
} from './camera';

describe('Kamera', () => {
  it('startet mit der Rückkamera und wechselt hin und her', () => {
    expect(START_FACING).toBe('environment');
    expect(nextFacing('environment')).toBe('user');
    expect(nextFacing('user')).toBe('environment');
  });

  it('spiegelt nur die Vorschau der Frontkamera', () => {
    expect(isMirrored('user')).toBe(true);
    expect(isMirrored('environment')).toBe(false);
  });

  it('fragt nie nach Ton und wünscht die gewählte Kamera', () => {
    const c = videoConstraints('user');
    expect(c.audio).toBe(false);
    expect(c.video).toMatchObject({ facingMode: { ideal: 'user' } });
    expect(videoConstraints('user', true)).toEqual({ video: true, audio: false });
  });

  it('ordnet Fehler ein', () => {
    expect(cameraErrorKind('NotAllowedError')).toBe('denied');
    expect(cameraErrorKind('SecurityError')).toBe('denied');
    expect(cameraErrorKind('NotFoundError')).toBe('none');
    expect(cameraErrorKind('NotReadableError')).toBe('busy');
    expect(cameraErrorKind('TypeError')).toBe('unsupported');
    expect(cameraErrorKind(undefined)).toBe('other');
    expect(cameraErrorKind('IrgendWas')).toBe('other');
  });

  it('versucht es nur bei unerfüllbaren Wünschen locker erneut', () => {
    expect(shouldRetryRelaxed('OverconstrainedError')).toBe(true);
    expect(shouldRetryRelaxed('NotAllowedError')).toBe(false);
  });

  it('begrenzt die Fotogröße und behält das Seitenverhältnis', () => {
    expect(captureSize(4000, 3000)).toEqual({ width: 2048, height: 1536 });
    expect(captureSize(3000, 4000)).toEqual({ width: 1536, height: 2048 });
    expect(captureSize(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(captureSize(0, 720)).toEqual({ width: 0, height: 0 });
  });

  it('benennt die Datei nach dem Zeitpunkt', () => {
    expect(captureFileName(new Date('2026-12-28T14:30:05Z'))).toBe('foto-20261228-143005.jpg');
  });
});
