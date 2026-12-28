// Neuer Beitrag: Fotos wählen (neu kodiert, ohne EXIF), Text, optional mit einem Fang verknüpfen. Ist ein Fang
// gewählt, lassen sich seine Fotos übernehmen (als Kopie). Aufruf aus einem Fang: /profil/neu?fang=<id>.
// Aus einer Session (Paket 12): /profil/neu?session=<id> – fügt ein Bild der Zusammenfassung (ohne Ort) ein.
import { usePromptBlock } from '../trips/promptBlock';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { de } from '../../i18n/de';
import { Page } from '../../design/components/Page';
import { Button } from '../../design/components/Button';
import { Notice } from '../../design/components/Notice';
import { SelectField, TextArea } from '../../design/components/Field';
import { SegmentedControl } from '../../design/components/SegmentedControl';
import type { Post } from '../../domain/schemas';
import { CloseIcon } from '../../design/icons';
import { CameraView } from '../camera/CameraView';
import { takeStagedPhotos } from './stagedPhotos';
import { getDb } from '../../data/db';
import { createPost } from '../../data/profileService';
import { storedUserId } from '../badges/badgeStore';
import { newId } from '../../domain/id';
import {
  canPublish,
  lengthText,
  MAX_PHOTOS_PER_POST,
  parsePostLength,
  photoRoom,
  POST_CAPTION_MAX,
} from '../../domain/profile';
import { CatchInfoFields } from './CatchInfoFields';
import { processPhoto, type ProcessedPhoto } from '../../lib/processPhoto';
import { PhotoThumb } from '../catches/CatchPhotos';
import { catchSummary } from './catchSummary';
import { usePhotos } from './usePhoto';
import { createSessionSummary } from '../sessions/share/sessionSummary';
import photoStyles from '../catches/CatchPhotos.module.css';
import styles from './Profile.module.css';

const t = de.profile;

export function NewPostPage() {
  // beim Beitrag-Erstellen kein Fenster „Session startet“ dazwischen (Wunsch Nutzer 2026-11-11)
  usePromptBlock();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [catchId, setCatchId] = useState(params.get('fang') ?? '');
  const [pending, setPending] = useState<{ key: string; photo: ProcessedPhoto }[]>([]);
  /** abgewählte Fangfotos (Standard: alle übernehmen) */
  const [skipped, setSkipped] = useState<string[]>([]);
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<NonNullable<Post['visibility']>>('friends');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** eigene Kameraansicht offen */
  const [camera, setCamera] = useState(false);
  // Fischart/Länge: folgen dem gewählten Fang, bis sie selbst geändert werden
  const [info, setInfo] = useState<{ species: string; length: string }>();
  const [lengthError, setLengthError] = useState<string>();
  /** Highlight einer gemeinsamen Session (Paket 8b) – nur bewusst, Standard aus */
  const [asHighlight, setAsHighlight] = useState(false);

  // Session-Zusammenfassung (Paket 12): einmal erstellen und als erstes Bild einfügen
  const summaryOf = params.get('session') ?? '';
  const [summary, setSummary] = useState<'loading' | 'error' | { groupId?: string | undefined } | undefined>(
    () => (summaryOf ? 'loading' : undefined),
  );
  useEffect(() => {
    if (!summaryOf) return;
    let live = true;
    createSessionSummary(summaryOf)
      .then((r) => {
        if (!live) return;
        if (!r) return setSummary('error');
        setPending((p) => [{ key: newId(), photo: r.photo }, ...p]);
        setCaption((c) => c || r.caption);
        setSummary({ groupId: r.groupId });
      })
      .catch(() => live && setSummary('error'));
    return () => {
      live = false;
    };
  }, [summaryOf]);

  const catches = useLiveQuery(
    async () => (await getDb().catches.orderBy('at').reverse().toArray()).filter((c) => !c.deletedAt),
    [],
  );
  const chosen = catches?.find((c) => c.id === catchId);
  const catchPhotos = usePhotos(chosen?.photoIds);
  const catchGroupId = useLiveQuery(
    async () => (chosen?.sessionId ? (await getDb().sessions.get(chosen.sessionId))?.groupId : undefined),
    [chosen?.sessionId],
  );
  const summaryGroup = typeof summary === 'object' ? summary.groupId : undefined;
  const groupId = catchGroupId ?? summaryGroup;
  const highlight = asHighlight && !!groupId && !!storedUserId();
  const takenFromCatch = (catchPhotos ?? []).filter((p) => !skipped.includes(p.id));
  const species = info?.species ?? chosen?.speciesId ?? '';
  const length = info?.length ?? lengthText(chosen?.lengthCm);
  const count = takenFromCatch.length + pending.length;
  const options = useMemo(
    () => [
      { value: '', label: t.noCatch },
      ...(catches ?? []).map((c) => ({ value: c.id, label: catchSummary(c) })),
    ],
    [catches],
  );

  const pick = async (files: File[]) => {
    setError(undefined);
    setBusy(true);
    const room = photoRoom(count);
    const added: typeof pending = [];
    for (const f of files.slice(0, room))
      try {
        added.push({ key: newId(), photo: await processPhoto(f) });
      } catch {
        setError(t.photoError);
      }
    if (files.length > room) setError(t.photoLimit(MAX_PHOTOS_PER_POST));
    setPending((p) => [...p, ...added]);
    setBusy(false);
  };

  // Fotos aus der Auswahl nach dem Plus-Knopf (Galerie oder Kamera) einmal übernehmen
  const stagedTaken = useRef(false);
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });
  useEffect(() => {
    if (stagedTaken.current) return;
    stagedTaken.current = true;
    const files = takeStagedPhotos();
    if (files.length) void Promise.resolve().then(() => pickRef.current(files));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canPublish(count)) return setError(count ? t.photoLimit(MAX_PHOTOS_PER_POST) : t.needPhoto);
    const lengthCm = parsePostLength(length);
    if (lengthCm === 'invalid') return setLengthError(t.catchInfo.lengthInvalid);
    setLengthError(undefined);
    setBusy(true);
    try {
      await createPost({
        caption: caption.trim(),
        catchId: chosen?.id,
        visibility: highlight ? 'friends' : visibility,
        speciesId: species || undefined,
        lengthCm,
        groupId: highlight ? groupId : undefined,
        // angemeldet: sofort auf dem Server sichern; sonst bleibt der Beitrag auf dem Gerät (bis zur Anmeldung)
        ...(storedUserId() ? { share: 'pending' as const, accountId: storedUserId() } : {}),
        photos: pending.map((p) => p.photo),
        catchPhotoIds: takenFromCatch.map((p) => p.id),
      });
      void navigate('/profil');
    } catch {
      setError(t.saveError);
      setBusy(false);
    }
  };

  const full = busy || count >= MAX_PHOTOS_PER_POST;
  const galleryInput = (
    <label className={photoStyles.fileLabel} aria-disabled={full || undefined}>
      {t.choosePhotos}
      <input
        type="file"
        accept="image/*"
        multiple
        disabled={full}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void pick(files);
        }}
      />
    </label>
  );
  const cameraButton = (
    <button
      type="button"
      className={photoStyles.fileLabel}
      aria-disabled={full || undefined}
      disabled={full}
      onClick={() => setCamera(true)}
    >
      {t.takePhoto}
    </button>
  );

  return (
    <Page title={t.newPost} back="/profil">
      <form className={`${styles.form} ${styles.postForm}`} onSubmit={(e) => void submit(e)} noValidate>
        {summaryOf && (
          <Notice tone={summary === 'error' ? 'error' : 'info'}>
            {summary === 'loading'
              ? de.sessionShare.preparing
              : summary === 'error'
                ? de.sessionShare.error
                : de.sessionShare.notice}
          </Notice>
        )}
        <SelectField
          label={t.linkCatch}
          value={catchId}
          options={options}
          onChange={(e) => {
            setCatchId(e.target.value);
            setSkipped([]);
            setInfo(undefined);
          }}
        />
        {!!catchPhotos?.length && (
          <fieldset className={photoStyles.picker}>
            <legend>{t.catchPhotos}</legend>
            <ul className={photoStyles.strip}>
              {catchPhotos.map((p, i) => {
                const on = !skipped.includes(p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={[photoStyles.thumb, styles.pickable].join(' ')}
                      aria-pressed={on}
                      aria-label={t.catchPhotoToggle(i + 1)}
                      onClick={() => setSkipped((s) => (on ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                    >
                      <PhotoThumb blob={p.thumb ?? p.blob} alt="" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        <fieldset className={photoStyles.picker}>
          <legend>{t.postPhotos}</legend>
          {pending.length > 0 && (
            <ul className={photoStyles.strip}>
              {pending.map((p, i) => (
                <li key={p.key} className={photoStyles.thumb}>
                  <PhotoThumb blob={p.photo.thumb} alt={t.photoAlt(i + 1)} />
                  <button
                    type="button"
                    className={photoStyles.remove}
                    aria-label={t.removePhoto(i + 1)}
                    onClick={() => setPending((all) => all.filter((x) => x.key !== p.key))}
                  >
                    <CloseIcon size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className={photoStyles.buttons}>
            {cameraButton}
            {galleryInput}
          </div>
          {busy && <p className="muted">{t.processing}</p>}
        </fieldset>
        <TextArea
          label={t.caption}
          value={caption}
          rows={4}
          maxLength={POST_CAPTION_MAX}
          onChange={(e) => setCaption(e.target.value)}
        />
        <CatchInfoFields
          speciesId={species}
          length={length}
          lengthError={lengthError}
          onSpecies={(v) => setInfo({ species: v, length })}
          onLength={(v) => setInfo({ species, length: v })}
        />
        {groupId && storedUserId() && (
          <label className={styles.highlightPick}>
            <input type="checkbox" checked={asHighlight} onChange={(e) => setAsHighlight(e.target.checked)} />
            <span>{t.asHighlight}</span>
          </label>
        )}
        {!highlight && <VisibilityField value={visibility} onChange={setVisibility} />}
        {error && <Notice tone="error">{error}</Notice>}
        <div className={styles.formActions}>
          <Button type="submit" disabled={busy || summary === 'loading'}>
            {t.publish}
          </Button>
          <Button variant="secondary" onClick={() => void navigate('/profil')}>
            {t.cancel}
          </Button>
        </div>
      </form>
      {camera && (
        <CameraView
          onClose={() => setCamera(false)}
          onPhotos={(files) => {
            setCamera(false);
            void pick(files);
          }}
        />
      )}
    </Page>
  );
}

export function VisibilityField({
  value,
  onChange,
}: {
  value: NonNullable<Post['visibility']>;
  onChange: (v: NonNullable<Post['visibility']>) => void;
}) {
  return (
    <div className={styles.visibility}>
      <span className={styles.fieldLabel} aria-hidden="true">
        {t.visibilityLabel}
      </span>
      <SegmentedControl
        label={t.visibilityLabel}
        value={value}
        onChange={onChange}
        options={[
          { value: 'private', label: t.visibility.private },
          { value: 'friends', label: t.visibility.friends },
          { value: 'public', label: t.visibility.public },
        ]}
      />
      {storedUserId() && value === 'public' && <small className="muted">{t.visibilityHintPublic}</small>}
    </div>
  );
}
