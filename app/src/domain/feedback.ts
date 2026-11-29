// Feedback-Bogen (Wunsch Nutzer 2026-11-29): angemeldete Nutzer schicken Art, Bewertungen und Text an die
// Moderation. Rein (ohne React, DB oder Netz). Grenzen wie auf dem Server (*_feedback.sql).
import { z } from 'zod';

export const FEEDBACK_KINDS = ['praise', 'idea', 'bug', 'other'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Bereiche, die einzeln bewertet werden können (gleiche Liste wie feedback_areas_ok auf dem Server) */
export const FEEDBACK_AREAS = ['map', 'catchbook', 'weather', 'sessions', 'feed', 'law', 'knots'] as const;
export type FeedbackArea = (typeof FEEDBACK_AREAS)[number];

export const FEEDBACK_MAX = 2000;
export type Stars = 1 | 2 | 3 | 4 | 5;
export type FeedbackPlatform = 'ios-app' | 'web';

export interface FeedbackDraft {
  kind: FeedbackKind;
  rating?: Stars | undefined;
  areas: Partial<Record<FeedbackArea, Stars>>;
  message: string;
  wantsReply: boolean;
}

export const emptyFeedback = (): FeedbackDraft => ({ kind: 'idea', areas: {}, message: '', wantsReply: false });

/** Was am Bogen fehlt oder zu viel ist; undefined = abschickbar */
export function feedbackIssue(d: FeedbackDraft): 'empty' | 'long' | undefined {
  const n = d.message.trim().length;
  if (n > FEEDBACK_MAX) return 'long';
  if (d.rating === undefined && n === 0) return 'empty';
  return undefined;
}

/** Eintrag erneut antippen nimmt die Bewertung zurück */
export const toggleStars = (current: Stars | undefined, picked: Stars): Stars | undefined =>
  current === picked ? undefined : picked;

/** Bereiche ohne Bewertung entfallen */
export function cleanAreas(
  areas: Partial<Record<FeedbackArea, Stars | undefined>>,
): Partial<Record<FeedbackArea, Stars>> {
  const out: Partial<Record<FeedbackArea, Stars>> = {};
  for (const a of FEEDBACK_AREAS) {
    const v = areas[a];
    if (v !== undefined) out[a] = v;
  }
  return out;
}

export function feedbackErrorKind(
  e: { message?: string } | undefined,
): 'tooMany' | 'banned' | 'empty' | 'long' | 'offline' | 'unknown' {
  const m = (e?.message ?? '').toLowerCase();
  if (m.includes('too_many')) return 'tooMany';
  if (m.includes('banned')) return 'banned';
  if (m.includes('empty')) return 'empty';
  if (m.includes('too_long')) return 'long';
  if (m.includes('fetch') || m.includes('network')) return 'offline';
  return 'unknown';
}

export type FeedbackStatus = 'open' | 'in_progress' | 'done';

export interface ModFeedback {
  id: string;
  createdAt: string;
  kind: FeedbackKind;
  rating?: Stars | undefined;
  areas: Partial<Record<FeedbackArea, Stars>>;
  message: string;
  wantsReply: boolean;
  appVersion?: string | undefined;
  platform: FeedbackPlatform;
  status: FeedbackStatus;
  note?: string | undefined;
  handledAt?: string | undefined;
  handledByName?: string | undefined;
  userId: string;
  userName?: string | undefined;
  username?: string | undefined;
}

const stars = z.number().int().min(1).max(5);
const opt = z.string().nullable().optional();
const Row = z.object({
  id: z.string(),
  created_at: z.string(),
  kind: z.enum(FEEDBACK_KINDS),
  rating: stars.nullable().optional(),
  areas: z.record(z.string(), z.unknown()).nullable().optional(),
  message: z.string().nullable().optional(),
  wants_reply: z.boolean().nullable().optional(),
  app_version: opt,
  platform: z.enum(['ios-app', 'web']),
  status: z.enum(['open', 'in_progress', 'done']),
  note: opt,
  handled_at: opt,
  handled_by_name: opt,
  user_id: z.string(),
  user_name: opt,
  user_username: opt,
});

/** Zeilen von mod_feedback_list; Unbrauchbares wird übersprungen */
export function parseModFeedback(rows: readonly unknown[] | null | undefined): ModFeedback[] {
  const out: ModFeedback[] = [];
  for (const r of rows ?? []) {
    const p = Row.safeParse(r);
    if (!p.success) continue;
    const d = p.data;
    const areas: Partial<Record<FeedbackArea, Stars>> = {};
    for (const a of FEEDBACK_AREAS) {
      const v = stars.safeParse(d.areas?.[a]);
      if (v.success) areas[a] = v.data as Stars;
    }
    out.push({
      id: d.id,
      createdAt: d.created_at,
      kind: d.kind,
      rating: (d.rating ?? undefined) as Stars | undefined,
      areas,
      message: d.message ?? '',
      wantsReply: d.wants_reply === true,
      appVersion: d.app_version ?? undefined,
      platform: d.platform,
      status: d.status,
      note: d.note ?? undefined,
      handledAt: d.handled_at ?? undefined,
      handledByName: d.handled_by_name ?? undefined,
      userId: d.user_id,
      userName: d.user_name ?? undefined,
      username: d.user_username ?? undefined,
    });
  }
  return out;
}
