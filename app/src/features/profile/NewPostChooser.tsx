// Auswahl nach dem Plus-Knopf im Profil: „Bild hochladen“ (Galerie des Geräts) oder „Foto aufnehmen“ (eigene
// Kameraansicht). Beides führt in denselben Weg: Die Fotos werden abgelegt (`stagePhotos`) und „Neuer Beitrag“
// nimmt sie wie jede andere Auswahl entgegen (`processPhoto` → `createPost`).
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { de } from '../../i18n/de';
import { Sheet } from '../../design/components/Sheet';
import { CameraIcon, ImagesIcon, PlusIcon } from '../../design/icons';
import { CameraView } from '../camera/CameraView';
import { useProviders } from '../../ports/providersContext';
import { stagePhotos } from './stagedPhotos';
import styles from './NewPostChooser.module.css';

const t = de.profile.chooser;

const FAB = 52;
const STEP = 64;

/** Zwei runde Knöpfe fächern aus dem Plus nach unten auf (Wunsch Nutzer 2026-12-29, Variante 2 der Vorschau) */
function PlusFan({
  anchor,
  onClose,
  onFiles,
  onCamera,
  native,
  onUpload,
}: {
  anchor: DOMRect;
  onClose: () => void;
  onFiles: (files: File[]) => void;
  onCamera: () => void;
  /** iPhone-App: „Bild hochladen“ öffnet über `onUpload` direkt die Mediathek */
  native: boolean;
  onUpload: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
    const id = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const close = () => {
    setOn(false);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(onClose, still ? 0 : 240);
  };
  const right = window.innerWidth - anchor.right;
  const place = (y: number, delay: number) =>
    ({
      '--r': `${right + (anchor.width - FAB) / 2}px`,
      '--t': `${anchor.top + (anchor.height - FAB) / 2}px`,
      '--y': `${y}px`,
      '--d': `${delay}ms`,
    }) as React.CSSProperties;
  return (
    <dialog
      ref={ref}
      aria-label={t.title}
      className={`${styles.fan} ${on ? styles.on : ''}`}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <button
        type="button"
        className={styles.plus}
        aria-label={de.common.close}
        style={{ top: anchor.top, right, width: anchor.width, height: anchor.height }}
        onClick={close}
      >
        <PlusIcon />
      </button>
      {native ? (
        <button type="button" className={styles.fanItem} style={place(STEP, 0)} onClick={onUpload}>
          <span className={styles.fanLabel}>{t.upload}</span>
          <span className={styles.fanBtn} aria-hidden="true">
            <ImagesIcon size={24} />
          </span>
        </button>
      ) : (
        /* Beschriftungsfeld statt Knopf: Die Auswahl muss direkt aus dem Antippen heraus aufgehen (iPhone-Browser) */
        <label className={styles.fanItem} style={place(STEP, 0)}>
          <span className={styles.fanLabel}>{t.upload}</span>
          <span className={styles.fanBtn} aria-hidden="true">
            <ImagesIcon size={24} />
          </span>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) onFiles(files);
            }}
          />
        </label>
      )}
      <button type="button" className={styles.fanItem} style={place(STEP * 2, 70)} onClick={onCamera}>
        <span className={styles.fanLabel}>{t.camera}</span>
        <span className={styles.fanBtn} aria-hidden="true">
          <CameraIcon size={24} />
        </span>
      </button>
    </dialog>
  );
}

export function NewPostChooser({
  open,
  onClose,
  anchor,
}: {
  open: boolean;
  onClose: () => void;
  /** Lage des Plus-Knopfs: mit Anker fächert die Auswahl daraus auf, sonst erscheint das Blatt von unten */
  anchor?: DOMRect | undefined;
}) {
  const navigate = useNavigate();
  const { photoPicker } = useProviders();
  const [camera, setCamera] = useState(false);

  const go = (files: File[]) => {
    stagePhotos(files);
    setCamera(false);
    onClose();
    void navigate('/profil/neu');
  };

  const upload = () => {
    void photoPicker.pick().then((files) => (files.length ? go(files) : undefined));
  };

  return (
    <>
      {open && !camera && anchor && (
        <PlusFan
          anchor={anchor}
          onClose={onClose}
          onFiles={go}
          onCamera={() => setCamera(true)}
          native={photoPicker.available}
          onUpload={upload}
        />
      )}
      <Sheet open={open && !camera && !anchor} title={t.title} onClose={onClose}>
        <div className={styles.options}>
          {photoPicker.available ? (
            <button type="button" className={styles.option} onClick={upload}>
              <span className={styles.icon} aria-hidden="true">
                <ImagesIcon size={26} />
              </span>
              <span className={styles.name}>{t.upload}</span>
            </button>
          ) : (
            /* Beschriftungsfeld statt Knopf: Die Auswahl muss direkt aus dem Antippen heraus aufgehen (iPhone-Browser) */
            <label className={styles.option}>
              <span className={styles.icon} aria-hidden="true">
                <ImagesIcon size={26} />
              </span>
              <span className={styles.name}>{t.upload}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = '';
                  if (files.length) go(files);
                }}
              />
            </label>
          )}
          <button type="button" className={styles.option} onClick={() => setCamera(true)}>
            <span className={styles.icon} aria-hidden="true">
              <CameraIcon size={26} />
            </span>
            <span className={styles.name}>{t.camera}</span>
          </button>
        </div>
      </Sheet>
      {open && camera && (
        <CameraView
          onClose={() => {
            setCamera(false);
            onClose();
          }}
          onPhotos={go}
        />
      )}
    </>
  );
}
