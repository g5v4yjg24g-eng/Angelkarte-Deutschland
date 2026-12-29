// Personen in Beiträgen markieren (Wunsch Nutzer 2026-12-29). Rein, ohne Netz.
// Markieren dürfen nur Personen, die sich gegenseitig folgen; Entfernen können Verfasser und markierte Person.
import { z } from 'zod';

/** höchstens so viele Markierungen je Beitrag (Server prüft dasselbe) */
export const MAX_TAGS = 10;

export const PostTagSchema = z.object({
  userId: z.string().min(1).max(64),
  username: z.string().min(1).max(40),
  displayName: z.string().max(80),
  /** Nummer des Fotos im Beitrag (0 = erstes) */
  photoIndex: z.number().int().min(0).max(19),
  /** Position im Foto als Anteil von Breite/Höhe (0–1) */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type PostTag = z.infer<typeof PostTagSchema>;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Position aus einem Tipp: Anteil im Rahmen, innen gehalten, damit das Namensschild nie am Rand klebt */
export function tapPosition(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
  const inset = (v: number) => Math.round(Math.min(0.95, Math.max(0.05, clamp01(v))) * 1000) / 1000;
  return { x: inset((clientX - rect.left) / rect.width), y: inset((clientY - rect.top) / rect.height) };
}

/** Markierung setzen oder verschieben (eine Person nur einmal); über dem Höchstwert bleibt die Liste, wie sie war */
export function upsertTag(tags: readonly PostTag[], tag: PostTag): PostTag[] {
  const without = tags.filter((t) => t.userId !== tag.userId);
  if (without.length === tags.length && tags.length >= MAX_TAGS) return [...tags];
  return [...without, tag];
}

export const removeTag = (tags: readonly PostTag[], userId: string): PostTag[] =>
  tags.filter((t) => t.userId !== userId);

/** Nach dem Entfernen von Fotos: Markierungen auf entfernten Fotos fallen weg, spätere rücken nach */
export function afterPhotoRemoved(tags: readonly PostTag[], removedIndex: number): PostTag[] {
  return tags
    .filter((t) => t.photoIndex !== removedIndex)
    .map((t) => (t.photoIndex > removedIndex ? { ...t, photoIndex: t.photoIndex - 1 } : t));
}

/** Nach dem Verschieben eines Fotos in der Reihe (von → nach) die Nummern der Markierungen mitführen */
export function afterPhotoMoved(tags: readonly PostTag[], from: number, to: number): PostTag[] {
  return tags.map((t) => {
    if (t.photoIndex === from) return { ...t, photoIndex: to };
    if (from < to && t.photoIndex > from && t.photoIndex <= to) return { ...t, photoIndex: t.photoIndex - 1 };
    if (from > to && t.photoIndex >= to && t.photoIndex < from) return { ...t, photoIndex: t.photoIndex + 1 };
    return t;
  });
}

/** Form für den Server (`set_post_tags`) */
export const tagsToRpc = (tags: readonly PostTag[]) =>
  tags.slice(0, MAX_TAGS).map((t) => ({ user: t.userId, photo: t.photoIndex, x: t.x, y: t.y }));

export const tagsOnPhoto = (tags: readonly PostTag[], photoIndex: number) =>
  tags.filter((t) => t.photoIndex === photoIndex);

/** Darf diese Person die Markierung entfernen? Die markierte Person selbst oder der Verfasser des Beitrags. */
export const canRemoveTag = (tag: Pick<PostTag, 'userId'>, me: string | undefined, authorId: string | undefined) =>
  !!me && (tag.userId === me || authorId === me);

const RowSchema = z.object({
  post_id: z.string(),
  user_id: z.string(),
  username: z.string(),
  display_name: z.string(),
  photo_index: z.number(),
  x: z.number(),
  y: z.number(),
});

/** Zeilen von `post_tags_for` je Beitrag; ungültige Zeilen werden übersprungen */
export function parseTagRows(rows: readonly unknown[] | null | undefined): Map<string, PostTag[]> {
  const out = new Map<string, PostTag[]>();
  for (const r of rows ?? []) {
    const p = RowSchema.safeParse(r);
    if (!p.success) continue;
    const d = p.data;
    const tag = PostTagSchema.safeParse({
      userId: d.user_id,
      username: d.username,
      displayName: d.display_name,
      photoIndex: Math.round(d.photo_index),
      x: d.x,
      y: d.y,
    });
    if (!tag.success) continue;
    const list = out.get(d.post_id) ?? [];
    list.push(tag.data);
    out.set(d.post_id, list);
  }
  return out;
}

/** Gleiche Markierungen? (Reihenfolge egal) – bestimmt, ob nachgezogen werden muss */
export function sameTags(a: readonly PostTag[] | undefined, b: readonly PostTag[] | undefined): boolean {
  const x = a ?? [];
  const y = b ?? [];
  if (x.length !== y.length) return false;
  const key = (t: PostTag) => `${t.userId}:${t.photoIndex}:${t.x}:${t.y}`;
  const set = new Set(x.map(key));
  return y.every((t) => set.has(key(t)));
}
