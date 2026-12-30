// Personen markieren (Wunsch Nutzer 2026-12-29): Foto antippen, dann die Person aus den gegenseitig Folgenden wählen.
// Die Markierungen hängen am Foto (`photoKey`), die Nummer im Beitrag ergibt sich erst beim Speichern.
import { useState } from 'react';
import { Avatar } from './Avatar';
import { useAvatarUrl } from './avatarUrls';
import { matchesQuery } from '../../domain/follows';
import { de } from '../../i18n/de';
import { Sheet } from '../../design/components/Sheet';
import { Button } from '../../design/components/Button';
import { Notice } from '../../design/components/Notice';
import { CloseIcon } from '../../design/icons';
import { MAX_TAGS, tapPosition, type PostTag } from '../../domain/postTags';
import { useFriends } from '../friends/useFriends';
import { useObjectUrl } from '../../lib/useObjectUrl';
import tg from './Tags.module.css';
import np from './NewPost.module.css';

const t = de.profile.tags;

export type DraftTag = Omit<PostTag, 'photoIndex'> & { photoKey: string };

export interface TagPhoto {
  key: string;
  blob: Blob | undefined;
}

function Img({ blob, alt }: { blob: Blob | undefined; alt: string }) {
  const url = useObjectUrl(blob);
  return url ? <img src={url} alt={alt} draggable={false} /> : null;
}

function PersonRow({
  f,
  enabled,
  onPick,
}: {
  f: { userId: string; username: string; displayName: string };
  enabled: boolean;
  onPick: () => void;
}) {
  const url = useAvatarUrl(f.userId);
  return (
    <li>
      <button type="button" className={tg.person} disabled={!enabled} onClick={onPick}>
        <Avatar url={url} size={40} />
        <span className={tg.personText}>
          <strong>{f.displayName || f.username}</strong>
          <small>@{f.username}</small>
        </span>
      </button>
    </li>
  );
}

export function TagPeopleSheet({
  open,
  onClose,
  photos,
  tags,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  photos: readonly TagPhoto[];
  tags: readonly DraftTag[];
  onChange: (tags: DraftTag[]) => void;
}) {
  const { state } = useFriends();
  const [current, setCurrent] = useState(0);
  const [point, setPoint] = useState<{ x: number; y: number }>();
  const [query, setQuery] = useState('');
  const photo = photos[Math.min(current, photos.length - 1)];
  const onPhoto = tags.filter((x) => x.photoKey === photo?.key);
  const full = tags.length >= MAX_TAGS;
  const mutual = state.kind === 'ready' ? state.list.filter((f) => f.status === 'accepted') : [];
  const free = mutual.filter((f) => !tags.some((x) => x.userId === f.userId) && matchesQuery(f, query));

  const place = (userId: string, username: string, displayName: string) => {
    if (!photo || !point) return;
    onChange([
      ...tags.filter((x) => x.userId !== userId),
      { photoKey: photo.key, userId, username, displayName, x: point.x, y: point.y },
    ]);
    setPoint(undefined);
    setQuery('');
  };

  return (
    <Sheet
      open={open}
      title={t.title}
      onClose={() => {
        setPoint(undefined);
        onClose();
      }}
    >
      <div className={np.sheetBody}>
        {photos.length > 1 && (
          <div className={tg.thumbs}>
            {photos.map((p, i) => (
              <button
                key={p.key}
                type="button"
                className={tg.thumb}
                aria-pressed={i === current}
                aria-label={t.photoN(i + 1)}
                onClick={() => {
                  setCurrent(i);
                  setPoint(undefined);
                }}
              >
                <Img blob={p.blob} alt="" />
              </button>
            ))}
          </div>
        )}
        {photo && (
          <div className={tg.stage}>
            <Img blob={photo.blob} alt="" />
            <button
              type="button"
              className={tg.tapLayer}
              aria-label={t.stageLabel}
              disabled={full}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                // Tastatur: Klick ohne Position → Mitte
                setPoint(
                  e.clientX === 0 && e.clientY === 0
                    ? { x: 0.5, y: 0.5 }
                    : tapPosition(e.clientX, e.clientY, r),
                );
              }}
            />
            {onPhoto.map((x) => (
              <span key={x.userId} className={tg.label} style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%` }}>
                {x.displayName || x.username}
              </span>
            ))}
            {!full && <span className={tg.stageHint}>{point ? t.who : t.tapHint}</span>}
            {point && <span className={tg.dot} style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }} />}
          </div>
        )}
        {full && <p className="muted">{t.limit(MAX_TAGS)}</p>}
        {tags.length > 0 && (
          <ul className={tg.chips}>
            {tags.map((x) => (
              <li key={x.userId} className={tg.chip}>
                <span>{x.displayName || x.username}</span>
                <button
                  type="button"
                  className={tg.chipX}
                  aria-label={t.remove(x.displayName || x.username)}
                  onClick={() => onChange(tags.filter((y) => y.userId !== x.userId))}
                >
                  <CloseIcon size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {state.kind === 'signedOut' && <Notice>{t.needAccount}</Notice>}
        {state.kind === 'loading' && <p className="muted">{t.loading}</p>}
        {state.kind === 'error' && <Notice tone="error">{t.error}</Notice>}
        {state.kind === 'ready' && !mutual.length && <p className="muted">{t.none}</p>}
        {mutual.length > 0 && (
          <section aria-label={t.who} className={tg.picker}>
            <input
              type="search"
              className={tg.search}
              value={query}
              placeholder={t.search}
              aria-label={t.search}
              onChange={(e) => setQuery(e.target.value)}
            />
            <ul className={tg.people}>
              {free.map((f) => (
                <PersonRow
                  key={f.userId}
                  f={f}
                  enabled={!!point && !full}
                  onPick={() => place(f.userId, f.username, f.displayName)}
                />
              ))}
            </ul>
          </section>
        )}
        <Button onClick={onClose}>{t.done}</Button>
      </div>
    </Sheet>
  );
}
