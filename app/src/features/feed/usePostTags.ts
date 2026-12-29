// Markierungen der gezeigten Beiträge (nur aktive, nur an sichtbaren Beiträgen); Entfernen sofort, bei Fehler zurück.
import { useCallback, useEffect, useState } from 'react';
import { de } from '../../i18n/de';
import type { PostTag } from '../../domain/postTags';
import { useProviders } from '../../ports/providersContext';

export function usePostTags(postIds: readonly string[]) {
  const { account } = useProviders();
  const [tags, setTags] = useState<ReadonlyMap<string, PostTag[]>>(new Map());
  const [error, setError] = useState<string>();
  const key = postIds.join(',');

  useEffect(() => {
    if (!key) return;
    let live = true;
    const ids = key.split(',');
    // höchstens 60 je Abfrage (Server), in Stücken
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60));
    Promise.all(chunks.map((c) => account.postTags(c)))
      .then((maps) => {
        if (!live) return;
        setTags((cur) => {
          const next = new Map(cur);
          for (const c of chunks) for (const id of c) next.delete(id);
          for (const m of maps) for (const [id, list] of m) next.set(id, list);
          return next;
        });
      })
      .catch(() => undefined); // Markierungen sind Beiwerk: ohne Netz bleiben sie leer
    return () => {
      live = false;
    };
  }, [account, key]);

  const remove = useCallback(
    (postId: string, userId: string) => {
      const before = tags.get(postId) ?? [];
      const set = (list: PostTag[]) =>
        setTags((cur) => {
          const next = new Map(cur);
          next.set(postId, list);
          return next;
        });
      set(before.filter((t) => t.userId !== userId));
      setError(undefined);
      account.removePostTag(postId, userId).catch(() => {
        set(before);
        setError(de.profile.tags.removeError);
      });
    },
    [account, tags],
  );

  return { tagsOf: (id: string) => tags.get(id) ?? [], remove, error, clearError: () => setError(undefined) };
}
