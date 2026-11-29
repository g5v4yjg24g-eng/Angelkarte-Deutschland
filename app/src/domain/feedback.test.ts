import { describe, expect, it } from 'vitest';
import {
  cleanAreas,
  emptyFeedback,
  feedbackErrorKind,
  feedbackIssue,
  parseModFeedback,
  toggleStars,
} from './feedback';

describe('Feedback-Bogen (FDB)', () => {
  it('leer ist nicht abschickbar, Sterne oder Text genügen, mehr als 2000 Zeichen nicht', () => {
    const d = emptyFeedback();
    expect(feedbackIssue(d)).toBe('empty');
    expect(feedbackIssue({ ...d, message: '   ' })).toBe('empty');
    expect(feedbackIssue({ ...d, message: 'Gut' })).toBeUndefined();
    expect(feedbackIssue({ ...d, rating: 4 })).toBeUndefined();
    expect(feedbackIssue({ ...d, message: 'a'.repeat(2001) })).toBe('long');
    expect(feedbackIssue({ ...d, message: 'a'.repeat(2000) })).toBeUndefined();
  });

  it('erneutes Antippen nimmt die Sterne zurück', () => {
    expect(toggleStars(undefined, 3)).toBe(3);
    expect(toggleStars(3, 3)).toBeUndefined();
    expect(toggleStars(3, 5)).toBe(5);
  });

  it('cleanAreas lässt nur bewertete Bereiche übrig', () => {
    expect(cleanAreas({ map: 5, weather: undefined as never })).toEqual({ map: 5 });
  });

  it('Fehlerarten vom Server', () => {
    expect(feedbackErrorKind(new Error('too_many'))).toBe('tooMany');
    expect(feedbackErrorKind(new Error('banned'))).toBe('banned');
    expect(feedbackErrorKind(new Error('Failed to fetch'))).toBe('offline');
    expect(feedbackErrorKind(new Error('x'))).toBe('unknown');
  });

  it('Serverzeilen prüfen: Unbrauchbares entfällt, Bereiche nur 1–5 und bekannt', () => {
    const row = {
      id: 'f1',
      created_at: '2026-11-29T10:00:00Z',
      kind: 'idea',
      rating: 4,
      areas: { map: 5, weather: 9, unbekannt: 3 },
      message: 'Hallo',
      wants_reply: true,
      app_version: '1.0',
      platform: 'ios-app',
      status: 'open',
      user_id: 'u1',
      user_name: 'Bert',
      user_username: 'bert',
    };
    const list = parseModFeedback([row, { ...row, id: 'f2', kind: 'spam' }, null]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'f1', rating: 4, areas: { map: 5 }, wantsReply: true, username: 'bert' });
  });
});
