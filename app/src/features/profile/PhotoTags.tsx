// Markierte Personen auf dem Foto (Wunsch Nutzer 2026-12-29): Personen-Symbol links unten blendet die Namen ein;
// entfernen können die markierte Person und der Verfasser des Beitrags.
import { useState } from 'react';
import { Link } from 'react-router';
import { de } from '../../i18n/de';
import { CloseIcon, TagPersonIcon } from '../../design/icons';
import { canRemoveTag, tagsOnPhoto, type PostTag } from '../../domain/postTags';
import tg from './Tags.module.css';

const t = de.profile.tags;

export function PhotoTags({
  tags,
  photoIndex,
  me,
  authorId,
  onRemove,
}: {
  tags: readonly PostTag[];
  photoIndex: number;
  /** eigene Nutzer-ID (fehlt ohne Anmeldung) */
  me: string | undefined;
  authorId: string | undefined;
  onRemove: (tag: PostTag) => void;
}) {
  const [shown, setShown] = useState(false);
  const here = tagsOnPhoto(tags, photoIndex);
  if (!here.length) return null;
  return (
    <>
      <button
        type="button"
        className={tg.tagToggle}
        aria-pressed={shown}
        aria-label={shown ? t.hide : t.show}
        onClick={() => setShown((v) => !v)}
      >
        <TagPersonIcon size={20} />
      </button>
      {shown && (
        <ul className={tg.shown} aria-label={t.title} style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {here.map((x) => (
            <li key={x.userId}>
              <span className={tg.label} style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%` }}>
                <Link to={`/profil/nutzer/${x.username}`} style={{ color: 'inherit', pointerEvents: 'auto' }}>
                  {x.displayName || x.username}
                </Link>
                {canRemoveTag(x, me, authorId) && (
                  <button
                    type="button"
                    className={tg.removeTag}
                    aria-label={t.remove(x.displayName || x.username)}
                    onClick={() => onRemove(x)}
                  >
                    <CloseIcon size={12} />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
