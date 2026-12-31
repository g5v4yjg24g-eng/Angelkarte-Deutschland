// Neuer Beitrag: Fotos wählen (neu kodiert, ohne EXIF), Text, optional mit einem Fang verknüpfen. Ist ein Fang
// gewählt, lassen sich seine Fotos übernehmen (als Kopie). Aufruf aus einem Fang: /profil/neu?fang=<id>.
// Aus einer Session (Paket 12): /profil/neu?session=<id> – fügt ein Bild der Zusammenfassung (ohne Ort) ein.
import { useProviders } from '../../ports/providersContext';
import { usePromptBlock } from '../trips/promptBlock';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { de } from '../../i18n/de';
import { Page } from '../../design/components/Page';
import { Button } from '../../design/components/Button';
import { Notice } from '../../design/components/Notice';
import { SelectField, TextArea } from '../../design/components/Field';
import { Sheet } from '../../design/components/Sheet';
import { SegmentedControl } from '../../design/components/SegmentedControl';
import type { Post } from '../../domain/schemas';
import { CameraIcon, ChevronRightIcon, CloseIcon, CropIcon, ImagesIcon, PlusIcon } from '../../design/icons';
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
import { TagPeopleSheet, type DraftTag } from './TagPeopleSheet';
import { processPhoto, type ProcessedPhoto } from '../../lib/processPhoto';
import { PhotoEditor } from '../photoedit/PhotoEditor';
import { useObjectUrl } from '../../lib/useObjectUrl';
import type { EditState } from '../../domain/photoEdit';
import { speciesById } from '../../domain/species';
import { catchSummary } from './catchSummary';
import { usePhotos } from './usePhoto';
import { createSessionSummary } from '../sessions/share/sessionSummary';
import np from './NewPost.module.css';
import styles from './Profile.module.css';

const t = de.profile;

/** Ein neues Foto im Beitrag; `original` + `edit` merken die Bearbeitung, damit sie sich wieder ändern lässt */
interface Pending {
  key: string;
  photo: ProcessedPhoto;
  original?: Blob;
  edit?: EditState;
}

type SheetKind = 'catch' | 'info' | 'visibility' | 'tags';

function Thumb({ blob, alt }: { blob: Blob | undefined; alt: string }) {
  const url = useObjectUrl(blob);
  return url ? <img src={url} alt={alt} className={np.img} draggable={false} /> : <span className={np.img} />;
}

export function NewPostPage() {
  // beim Beitrag-Erstellen kein Fenster „Session startet“ dazwischen (Wunsch Nutzer 2026-11-11)
  usePromptBlock();
  const navigate = useNavigate();
  const { photoPicker } = useProviders();
  const [params] = useSearchParams();
  const [catchId, setCatchId] = useState(params.get('fang') ?? '');
  const [pending, setPending] = useState<Pending[]>([]);
  /** abgewählte Fangfotos (Standard: alle übernehmen) */
  const [skipped, setSkipped] = useState<string[]>([]);
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<NonNullable<Post['visibility']>>('friends');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** eigene Kameraansicht offen */
  const [camera, setCamera] = useState(false);
  /** geöffnetes Auswahlblatt (Fang, Fischart & Länge, Sichtbarkeit) */
  const [sheet, setSheet] = useState<SheetKind>();
  /** Foto in der Bearbeitung (Schlüssel eines neuen Fotos) */
  const [editing, setEditing] = useState<string>();
  // Fischart/Länge: folgen dem gewählten Fang, bis sie selbst geändert werden
  const [info, setInfo] = useState<{ species: string; length: string }>();
  const [lengthError, setLengthError] = useState<string>();
  /** Highlight einer gemeinsamen Session (Paket 8b) – nur bewusst, Standard aus */
  const [asHighlight, setAsHighlight] = useState(false);
  /** markierte Personen (je Foto über dessen Schlüssel; Nummer im Beitrag ergibt sich beim Speichern) */
  const [tags, setTags] = useState<DraftTag[]>([]);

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
    if (lengthCm === 'invalid') {
      setLengthError(t.catchInfo.lengthInvalid);
      return setSheet('info');
    }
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
        tags: postTags,
      });
      void navigate('/profil');
    } catch {
      setError(t.saveError);
      setBusy(false);
    }
  };

  const full = busy || count >= MAX_PHOTOS_PER_POST;

  // Alle Fangfotos als eigene (neue) Fotos übernehmen, damit sich Reihenfolge und Bearbeitung nicht trennen
  const materialize = (): Pending[] => {
    const fromCatch: Pending[] = takenFromCatch.map((p) => ({
      key: `catch-${p.id}`,
      photo: {
        blob: p.blob,
        thumb: p.thumb ?? p.blob,
        mime: 'image/jpeg',
        width: p.width ?? 1,
        height: p.height ?? 1,
      },
    }));
    const all = [...fromCatch, ...pending];
    setPending(all);
    setSkipped((s) => [...s, ...takenFromCatch.map((p) => p.id)]);
    return all;
  };
  const startEdit = (key: string) => {
    if (!pending.some((p) => p.key === key)) materialize();
    setEditing(key);
  };
  const items: { key: string; thumb: Blob | undefined; full: Blob | undefined; remove: () => void }[] = [
    ...takenFromCatch.map((p) => ({
      key: `catch-${p.id}`,
      thumb: p.thumb ?? p.blob,
      full: p.blob,
      remove: () => setSkipped((s) => [...s, p.id]),
    })),
    ...pending.map((p) => ({
      key: p.key,
      thumb: p.photo.thumb,
      full: p.photo.blob,
      remove: () => setPending((all) => all.filter((x) => x.key !== p.key)),
    })),
  ];
  // Markierungen mit der Nummer des Fotos im Beitrag; nicht bei „Nur ich“, nicht für entfernte Fotos
  const tagPhotos = items.map((it) => ({ key: it.key, blob: it.full ?? it.thumb }));
  const taggingAllowed = highlight || visibility !== 'private';
  const postTags = taggingAllowed
    ? tags.flatMap(({ photoKey, ...rest }) => {
        const photoIndex = items.findIndex((it) => it.key === photoKey);
        return photoIndex < 0 ? [] : [{ ...rest, photoIndex }];
      })
    : [];
  const first = items[0];
  const editingItem = pending.find((p) => p.key === editing);

  const fileInput = (children: ReactNode, className: string | undefined) =>
    photoPicker.available ? (
      // iPhone-App: direkt die Mediathek, ohne das Zwischenmenü von iOS
      <button
        type="button"
        className={className}
        disabled={full}
        onClick={() => void photoPicker.pick().then((files) => (files.length ? pick(files) : undefined))}
      >
        {children}
      </button>
    ) : (
      <label className={className} aria-disabled={full || undefined}>
        {children}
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

  const catchValue = chosen ? catchSummary(chosen) : t.noCatch;
  const speciesName = species ? speciesById(species)?.de : undefined;
  const parsedLength = parsePostLength(length);
  const infoValue = [
    speciesName,
    typeof parsedLength === 'number' ? `${lengthText(parsedLength)} cm` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const row = (kind: SheetKind, label: string, value: string) => (
    <button key={kind} type="button" className={np.row} onClick={() => setSheet(kind)}>
      <span>{label}</span>
      <span className={np.value}>
        <span className={np.valueText}>{value}</span>
        <ChevronRightIcon size={18} />
      </span>
    </button>
  );

  const photoStrip = (
    <ul className={first ? `${np.strip} ${np.stripOver}` : np.strip} aria-label={t.postPhotos}>
      {items.map((it, i) => (
        <li key={it.key} className={np.stripItem}>
          <button
            type="button"
            className={np.stripBtn}
            onClick={() => startEdit(it.key)}
            aria-label={t.editPhoto(i + 1)}
          >
            <Thumb blob={it.thumb} alt={t.photoAlt(i + 1)} />
          </button>
          <button type="button" className={np.remove} aria-label={t.removePhoto(i + 1)} onClick={it.remove}>
            <CloseIcon size={14} />
          </button>
        </li>
      ))}
      {first && (
        <li>
          {fileInput(
            <>
              <ImagesIcon size={22} />
              <span className="visually-hidden">{t.choosePhotos}</span>
            </>,
            np.add,
          )}
        </li>
      )}
      <li>
        <button
          type="button"
          className={np.add}
          disabled={full}
          aria-disabled={full || undefined}
          onClick={() => setCamera(true)}
        >
          <CameraIcon size={22} />
          <span className="visually-hidden">{t.takePhoto}</span>
        </button>
      </li>
    </ul>
  );

  return (
    <Page
      title={t.newPost}
      back="/profil"
      action={
        <button
          type="submit"
          form="new-post-form"
          className={np.submit}
          disabled={busy || summary === 'loading'}
        >
          {t.publish}
        </button>
      }
    >
      <form
        id="new-post-form"
        className={`${styles.form} ${styles.postForm} ${np.form}`}
        onSubmit={(e) => void submit(e)}
        noValidate
      >
        {summaryOf && (
          <Notice tone={summary === 'error' ? 'error' : 'info'}>
            {summary === 'loading'
              ? de.sessionShare.preparing
              : summary === 'error'
                ? de.sessionShare.error
                : de.sessionShare.notice}
          </Notice>
        )}
        {first ? (
          <>
            <div className={np.hero}>
              <button
                type="button"
                className={np.coverBig}
                onClick={() => startEdit(first.key)}
                aria-label={t.editPhoto(1)}
              >
                <Thumb blob={first.full ?? first.thumb} alt="" />
                <span className={np.editBadge} aria-hidden="true">
                  <CropIcon size={16} />
                </span>
              </button>
              {photoStrip}
            </div>
            <TextArea
              label={t.caption}
              hideLabel
              placeholder={t.captionPlaceholder}
              value={caption}
              rows={2}
              maxLength={POST_CAPTION_MAX}
              onChange={(e) => setCaption(e.target.value)}
            />
          </>
        ) : (
          <>
            <div className={np.composer}>
              {fileInput(
                <>
                  <PlusIcon size={26} />
                  <span className="visually-hidden">{t.choosePhotos}</span>
                </>,
                `${np.cover} ${np.coverEmpty}`,
              )}
              <TextArea
                label={t.caption}
                hideLabel
                placeholder={t.captionPlaceholder}
                value={caption}
                rows={4}
                maxLength={POST_CAPTION_MAX}
                onChange={(e) => setCaption(e.target.value)}
              />
            </div>
            {photoStrip}
          </>
        )}
        {busy && <p className="muted">{t.processing}</p>}
        <div className={np.rows}>
          {row('catch', t.linkCatch, catchValue)}
          {row('info', t.catchInfo.rowLabel, infoValue || t.catchInfo.none)}
          {!highlight && row('visibility', t.visibilityLabel, t.visibility[visibility])}
          {storedUserId() &&
            taggingAllowed &&
            !!first &&
            row(
              'tags',
              de.profile.tags.row,
              postTags.length ? de.profile.tags.rowCount(postTags.length) : de.profile.tags.rowNone,
            )}
        </div>
        {groupId && storedUserId() && (
          <label className={styles.highlightPick}>
            <input type="checkbox" checked={asHighlight} onChange={(e) => setAsHighlight(e.target.checked)} />
            <span>{t.asHighlight}</span>
          </label>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </form>

      <Sheet open={sheet === 'catch'} title={t.linkCatch} onClose={() => setSheet(undefined)}>
        <div className={np.sheetBody}>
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
            <fieldset className={np.catchPhotos}>
              <legend>{t.catchPhotos}</legend>
              <ul className={np.strip}>
                {catchPhotos.map((p, i) => {
                  const on = !skipped.includes(p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        className={`${np.stripBtn} ${np.pickable}`}
                        aria-pressed={on}
                        aria-label={t.catchPhotoToggle(i + 1)}
                        onClick={() => setSkipped((s) => (on ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                      >
                        <Thumb blob={p.thumb ?? p.blob} alt="" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          <Button onClick={() => setSheet(undefined)}>{t.catchInfo.ok}</Button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'info'} title={t.catchInfo.rowLabel} onClose={() => setSheet(undefined)}>
        <div className={np.sheetBody}>
          <CatchInfoFields
            speciesId={species}
            length={length}
            lengthError={lengthError}
            onSpecies={(v) => setInfo({ species: v, length })}
            onLength={(v) => setInfo({ species, length: v })}
          />
          <Button onClick={() => setSheet(undefined)}>{t.catchInfo.ok}</Button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'visibility'} title={t.visibilityLabel} onClose={() => setSheet(undefined)}>
        <div className={np.sheetBody}>
          <VisibilityField value={visibility} onChange={setVisibility} />
          <Button onClick={() => setSheet(undefined)}>{t.catchInfo.ok}</Button>
        </div>
      </Sheet>

      <TagPeopleSheet
        open={sheet === 'tags'}
        onClose={() => setSheet(undefined)}
        photos={tagPhotos}
        tags={tags.filter((x) => items.some((it) => it.key === x.photoKey))}
        onChange={setTags}
      />

      {camera && (
        <CameraView
          onClose={() => setCamera(false)}
          onPhotos={(files) => {
            setCamera(false);
            void pick(files);
          }}
        />
      )}
      {editingItem && (
        <PhotoEditor
          source={editingItem.original ?? editingItem.photo.blob}
          initial={editingItem.edit}
          onCancel={() => setEditing(undefined)}
          onDone={(photo, state) => {
            setPending((all) =>
              all.map((p) =>
                p.key === editingItem.key
                  ? { ...p, photo, edit: state, original: p.original ?? p.photo.blob }
                  : p,
              ),
            );
            setEditing(undefined);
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
