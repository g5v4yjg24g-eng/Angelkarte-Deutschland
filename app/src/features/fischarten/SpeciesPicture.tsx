// Foto der Art im Wasser (Wikimedia Commons) – ohne Foto die eigene Zeichnung.
import { thumbUrl, attribution, type WaterPhoto } from '../../domain/waterPhotos';
import { FishArt } from '../fischdex/FishArt';
import { de } from '../../i18n/de';
import styles from './Fischarten.module.css';

export function SpeciesThumb({ id, name, photo }: { id: string; name: string; photo: WaterPhoto | undefined }) {
  return (
    <span className={styles.thumb}>
      {photo ? (
        <img src={thumbUrl(photo, 250)} alt="" loading="lazy" decoding="async" width={72} height={54} />
      ) : (
        <FishArt speciesId={id} caught size={60} />
      )}
      <span hidden>{name}</span>
    </span>
  );
}

export function SpeciesHero({ id, name, photo }: { id: string; name: string; photo: WaterPhoto | undefined }) {
  return (
    <div className={styles.hero}>
      {photo ? (
        <>
          <img src={thumbUrl(photo, 960)} alt={de.fischarten.photoAlt(name)} decoding="async" />
          <a className={styles.credit} href={photo.p} target="_blank" rel="noopener noreferrer">
            {attribution(photo)}
          </a>
        </>
      ) : (
        <FishArt speciesId={id} caught size={240} />
      )}
    </div>
  );
}
