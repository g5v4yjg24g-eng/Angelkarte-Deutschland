// Auswahl nach dem Plus-Knopf im Profil: „Bild hochladen“ (Galerie des Geräts) oder „Foto aufnehmen“ (eigene
// Kameraansicht). Beides führt in denselben Weg: Die Fotos werden abgelegt (`stagePhotos`) und „Neuer Beitrag“
// nimmt sie wie jede andere Auswahl entgegen (`processPhoto` → `createPost`).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { de } from '../../i18n/de';
import { Sheet } from '../../design/components/Sheet';
import { CameraIcon, ImagesIcon } from '../../design/icons';
import { CameraView } from '../camera/CameraView';
import { stagePhotos } from './stagedPhotos';
import styles from './NewPostChooser.module.css';

const t = de.profile.chooser;

export function NewPostChooser({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [camera, setCamera] = useState(false);

  const go = (files: File[]) => {
    stagePhotos(files);
    setCamera(false);
    onClose();
    void navigate('/profil/neu');
  };

  return (
    <>
      <Sheet open={open && !camera} title={t.title} onClose={onClose}>
        <div className={styles.options}>
          {/* Beschriftungsfeld statt Knopf: Die Auswahl muss direkt aus dem Antippen heraus aufgehen (iPhone) */}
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
