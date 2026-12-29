import { describe, expect, it } from 'vitest';
import {
  MAX_TAGS,
  afterPhotoMoved,
  afterPhotoRemoved,
  canRemoveTag,
  parseTagRows,
  removeTag,
  sameTags,
  tagsToRpc,
  tapPosition,
  upsertTag,
  type PostTag,
} from './postTags';

const tag = (userId: string, photoIndex = 0, x = 0.5, y = 0.5): PostTag => ({
  userId,
  username: userId,
  displayName: userId.toUpperCase(),
  photoIndex,
  x,
  y,
});

describe('postTags', () => {
  it('rechnet einen Tipp in Anteile um und hält ihn vom Rand fern', () => {
    const rect = { left: 10, top: 20, width: 200, height: 250 };
    expect(tapPosition(110, 145, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(tapPosition(0, 0, rect)).toEqual({ x: 0.05, y: 0.05 });
    expect(tapPosition(999, 999, rect)).toEqual({ x: 0.95, y: 0.95 });
    expect(tapPosition(5, 5, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0.5, y: 0.5 });
  });

  it('setzt eine Person nur einmal und verschiebt sie', () => {
    const a = upsertTag([tag('a', 0, 0.1, 0.1)], tag('a', 1, 0.9, 0.9));
    expect(a).toEqual([tag('a', 1, 0.9, 0.9)]);
  });

  it('nimmt über dem Höchstwert keine weitere Person auf', () => {
    const full = Array.from({ length: MAX_TAGS }, (_, i) => tag(`u${i}`));
    expect(upsertTag(full, tag('neu'))).toHaveLength(MAX_TAGS);
    expect(upsertTag(full, tag('u3', 0, 0.2, 0.2))).toHaveLength(MAX_TAGS);
  });

  it('entfernt Markierungen und führt Foto-Nummern nach', () => {
    const tags = [tag('a', 0), tag('b', 1), tag('c', 2)];
    expect(removeTag(tags, 'b').map((t) => t.userId)).toEqual(['a', 'c']);
    expect(afterPhotoRemoved(tags, 1).map((t) => [t.userId, t.photoIndex])).toEqual([
      ['a', 0],
      ['c', 1],
    ]);
    expect(afterPhotoMoved(tags, 0, 2).map((t) => [t.userId, t.photoIndex])).toEqual([
      ['a', 2],
      ['b', 0],
      ['c', 1],
    ]);
    expect(afterPhotoMoved(tags, 2, 0).map((t) => [t.userId, t.photoIndex])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 0],
    ]);
  });

  it('entfernen dürfen die markierte Person und der Verfasser', () => {
    expect(canRemoveTag({ userId: 'b' }, 'b', 'a')).toBe(true);
    expect(canRemoveTag({ userId: 'b' }, 'a', 'a')).toBe(true);
    expect(canRemoveTag({ userId: 'b' }, 'c', 'a')).toBe(false);
    expect(canRemoveTag({ userId: 'b' }, undefined, 'a')).toBe(false);
  });

  it('bildet die Form für den Server', () => {
    expect(tagsToRpc([tag('a', 2, 0.25, 0.75)])).toEqual([{ user: 'a', photo: 2, x: 0.25, y: 0.75 }]);
  });

  it('liest Serverzeilen und überspringt kaputte', () => {
    const m = parseTagRows([
      { post_id: 'p1', user_id: 'u1', username: 'anna', display_name: 'Anna', photo_index: 1, x: 0.2, y: 0.4 },
      { post_id: 'p1', user_id: 'u2', username: 'bert', display_name: 'Bert', photo_index: 0, x: 2, y: 0.4 },
      { nonsense: true },
    ]);
    expect(m.get('p1')).toHaveLength(1);
    expect(m.get('p1')?.[0]?.username).toBe('anna');
  });

  it('vergleicht Listen ohne Reihenfolge', () => {
    expect(sameTags([tag('a'), tag('b')], [tag('b'), tag('a')])).toBe(true);
    expect(sameTags([tag('a')], [tag('a', 1)])).toBe(false);
    expect(sameTags(undefined, [])).toBe(true);
  });
});
