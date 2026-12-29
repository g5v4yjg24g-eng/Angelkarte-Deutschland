// Eigene Kameraansicht im Vollbild (Beitrag erstellen): Vorschau über den ganzen Bildschirm, Wechsel zwischen Front- und
// Rückkamera, Auslöser, Galerie. Keine Filter, keine Bearbeitung. Nach der Aufnahme: Vorschau, bestätigen oder neu.
// Die Ansicht ist nur eingebunden, solange sie offen ist – beim Schließen endet der Kamerastrom (Ausschalten der
// Kamera-Anzeige am Gerät). Das Foto geht als Datei zurück und läuft danach wie jedes andere durch `processPhoto`.
import { useEffect, useRef, useState } from 'react';
import { de } from '../../i18n/de';
import { CameraIcon, CloseIcon, ImagesIcon, RefreshIcon } from '../../design/icons';
import { cameraErrorKind, isMirrored, nextFacing, START_FACING, type CameraErrorKind, type Facing } from '../../domain/camera';
import { grabPhoto, openCamera, stopStream } from '../../lib/cameraStream';
import { useHaptics } from '../haptics/useHaptics';
import { usePromptBlock } from '../trips/promptBlock';
import styles from './Camera.module.css';

const t = de.profile.camera;

export function CameraView({
  onClose,
  onPhotos,
}: {
  onClose: () => void;
  /** Aufgenommenes (bestätigtes) Foto oder aus der Galerie/Systemkamera gewählte Fotos */
  onPhotos: (files: File[]) => void;
}) {
  // kein Fenster „Session startet“ dazwischen, solange die Kamera offen ist
  usePromptBlock();
  const haptics = useHaptics();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<Facing>(START_FACING);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<CameraErrorKind>();
  const [captureFailed, setCaptureFailed] = useState(false);
  const [shot, setShot] = useState<{ file: File; url: string }>();
  const [busy, setBusy] = useState(false);
  /** App im Hintergrund: Kamera aus, danach neu starten (iOS beendet den Strom ohnehin) */
  const [away, setAway] = useState(() => document.visibilityState === 'hidden');

  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, []);

  useEffect(() => {
    const on = () => setAway(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // Kamerastrom: läuft nur ohne Foto-Vorschau und bei sichtbarer App; jedes Aufräumen beendet alle Spuren
  useEffect(() => {
    if (shot || away) return;
    const v = videoRef.current;
    let cancelled = false;
    let stream: MediaStream | undefined;
    openCamera(facing)
      .then((s) => {
        if (cancelled || !v) {
          stopStream(s);
          return;
        }
        stream = s;
        v.srcObject = s;
        s.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (cancelled) return;
          setLive(false);
          setError('busy');
        });
        v.play().catch(() => undefined); // „playing“ meldet, sobald Bilder kommen
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(cameraErrorKind(e instanceof DOMException ? e.name : undefined));
      });
    return () => {
      cancelled = true;
      stopStream(stream);
      if (v) v.srcObject = null;
    };
  }, [facing, shot, away]);

  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  const flip = () => {
    haptics.light();
    setLive(false);
    setError(undefined);
    setFacing(nextFacing);
  };

  const snap = async () => {
    const v = videoRef.current;
    if (!v || !live || busy) return;
    setBusy(true);
    setCaptureFailed(false);
    haptics.medium();
    try {
      const file = await grabPhoto(v);
      setShot({ file, url: URL.createObjectURL(file) });
    } catch {
      setCaptureFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const retake = () => {
    setLive(false);
    setError(undefined);
    setShot(undefined);
  };

  const pickFrom = (files: FileList | null, input: HTMLInputElement) => {
    const list = [...(files ?? [])];
    input.value = '';
    if (list.length) onPhotos(list);
  };

  const fileInput = (opts: { multiple?: boolean; capture?: boolean }) => (
    <input
      type="file"
      accept="image/*"
      {...(opts.multiple ? { multiple: true } : {})}
      {...(opts.capture ? { capture: 'environment' as const } : {})}
      onChange={(e) => pickFrom(e.target.files, e.target)}
    />
  );

  return (
    <dialog
      ref={dialogRef}
      className={styles.camera}
      aria-label={t.label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {shot ? (
        <img className={`${styles.media} ${styles.still}`} src={shot.url} alt={t.previewAlt} />
      ) : (
        <video
          ref={videoRef}
          className={`${styles.media} ${isMirrored(facing) ? styles.mirror : ''}`}
          playsInline
          muted
          autoPlay
          aria-hidden="true"
          onPlaying={() => {
            setLive(true);
            setError(undefined);
          }}
        />
      )}

      <div className={styles.top}>
        <button type="button" className={styles.round} onClick={onClose} aria-label={t.close}>
          <CloseIcon size={22} />
        </button>
        {!shot && (
          <button
            type="button"
            className={styles.round}
            onClick={flip}
            aria-label={t.flipTo[nextFacing(facing)]}
            disabled={!!error && error !== 'busy'}
          >
            <RefreshIcon size={22} />
          </button>
        )}
      </div>

      {!shot && !live && !error && (
        <p className="visually-hidden" role="status">
          {t.starting}
        </p>
      )}
      {!shot && error && (
        <div className={styles.errorBox} role="alert">
          <CameraIcon size={36} />
          <p>{t.errors[error]}</p>
          <div className={styles.errorActions}>
            <label className={styles.pill}>
              {t.systemCamera}
              {fileInput({ capture: true })}
            </label>
            <label className={styles.pill}>
              {t.gallery}
              {fileInput({ multiple: true })}
            </label>
          </div>
        </div>
      )}
      {captureFailed && (
        <p className={styles.toast} role="alert">
          {t.errors.capture}
        </p>
      )}

      <div className={styles.bottom}>
        {shot ? (
          <>
            <button type="button" className={styles.pill} onClick={retake}>
              {t.retake}
            </button>
            <button type="button" className={`${styles.pill} ${styles.primary}`} onClick={() => onPhotos([shot.file])}>
              {t.use}
            </button>
          </>
        ) : (
          <>
            <label className={styles.round} aria-label={t.gallery}>
              <ImagesIcon size={24} />
              {fileInput({ multiple: true })}
            </label>
            <button
              type="button"
              className={`${styles.shutter} ${error ? styles.off : ''} ${!live && !error ? styles.starting : ''}`}
              onClick={() => void snap()}
              disabled={!live || busy}
              aria-label={t.shutter}
            >
              <span />
            </button>
            <span className={styles.spacer} aria-hidden="true" />
          </>
        )}
      </div>
    </dialog>
  );
}
