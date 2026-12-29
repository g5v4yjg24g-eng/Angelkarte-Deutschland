// Zod-Schemas aller gespeicherten Nutzerdaten (DATA_MODEL §5). Dasselbe Schema dient
// Datenbank-Schreibzugriffen, Import und (ab M5) Formularen.
import { z } from 'zod';
import { WeatherSnapshotSchema } from './weather';
import { MAX_TAGS, PostTagSchema } from './postTags';
import { GaugeSnapshotSchema } from './gauges';
import { pauseIssue } from './session';
import { STATE_CODES } from './water';

const isoDateTime = z.iso.datetime({ offset: true });
const id = z.string().min(1).max(100);
const text = (max: number) => z.string().max(max);

export const LatLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const MetaSchema = z.object({
  id,
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  deletedAt: isoDateTime.optional(),
  rev: z.number().int().min(0),
});

/** Gewässerbezug. waterId folgt ab M4 (Pipeline); bis dahin ggf. nur der Name (z. B. aus der Alt-App). */
const WaterRefSchema = {
  waterId: id.optional(),
  waterSnapshot: z
    .object({
      name: text(200).optional(),
      centroid: LatLngSchema.optional(),
      /** Ort des Gewässers (Gemeinde, sonst Kreis) aus den Gewässerdaten */
      place: text(120).optional(),
      /** eigener Name für ein unbekanntes Gewässer – gilt nur im Fangbuch */
      customName: text(80).optional(),
    })
    .optional(),
};

/** Unveränderte Originaldaten aus einem Fremdformat, damit beim Import nichts verloren geht. */
const LegacySchema = z.object({ source: z.literal('angelkarte-v2'), raw: z.record(z.string(), z.unknown()) });

export const PlaceTypeSchema = z.enum(['spot', 'jetty', 'parking', 'access', 'hazard', 'other']);

export const PlaceSchema = MetaSchema.extend({
  type: PlaceTypeSchema,
  name: text(80).optional(),
  notes: text(2000).optional(),
  position: LatLngSchema.extend({
    accuracyM: z.number().min(0).optional(),
    source: z.enum(['map-tap', 'gps', 'import']),
  }),
  ...WaterRefSchema,
  photoIds: z.array(id).optional(),
  /** Mit Freunden geteilt (Spot-Verbindungen); fehlt = geteilt, `false` = nur für mich */
  sharedWithFriends: z.boolean().optional(),
});

export const CatchOutcomeSchema = z.enum(['caught', 'contact', 'missed_bite', 'observation']);
export const MethodSchema = z.enum([
  'spinning',
  'jigging',
  'dropshot',
  'bottom',
  'float',
  'feeder',
  'fly',
  'trolling',
  'other',
]);
export const BaitTypeSchema = z.enum([
  'softbait',
  'crankbait',
  'spinner',
  'spoon',
  'spinnerbait',
  'chatterbait',
  'jigspinner',
  'natural',
  'other',
]);
const Compass8 = z.enum(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

export const BaitSchema = z.object({
  name: text(120).optional(),
  type: BaitTypeSchema.optional(),
  color: text(60).optional(),
  sizeCm: z.number().min(0).max(100).optional(),
  weightG: z.number().min(0).max(1000).optional(),
  hookSize: text(20).optional(),
});

export const ConditionsSchema = z.object({
  sky: z.enum(['sunny', 'cloudy', 'rain', 'mixed']).optional(),
  cloudCover: z.enum(['0-25', '25-50', '50-75', '75-100']).optional(),
  airTempC: z.number().min(-40).max(50).optional(),
  waterTempC: z.number().min(0).max(40).optional(),
  windBft: z.number().int().min(0).max(12).optional(),
  windDir: Compass8.optional(),
  pressureHpa: z.number().min(850).max(1100).optional(),
  pressureTrend: z.enum(['falling', 'steady', 'rising']).optional(),
  turbidity: z.enum(['clear', 'slightly_turbid', 'turbid']).optional(),
  waterPlants: z.enum(['none', 'few', 'many']).optional(),
});

export const CatchSchema = MetaSchema.extend({
  outcome: CatchOutcomeSchema,
  contactDetail: z.enum(['lost_on_hook_set', 'lost_in_fight', 'lost_at_landing']).optional(),
  contactIntensity: z.number().int().min(1).max(5).optional(),
  at: isoDateTime,
  tz: text(60),
  position: LatLngSchema.extend({
    accuracyM: z.number().min(0).optional(),
    source: z.enum(['map-tap', 'gps', 'place', 'import']),
  }).optional(),
  ...WaterRefSchema,
  placeId: id.optional(),
  sessionId: id.optional(),
  /** Bundesland des Fangorts (aus den Landesgrenzen oder vom Nutzer gewählt) für die Rechts-Warnung */
  stateCode: z.enum(STATE_CODES).optional(),
  speciesId: id.optional(),
  speciesCertainty: z.enum(['certain', 'likely', 'guess']).optional(),
  speciesSource: z.enum(['user', 'ai-suggestion']).optional(),
  lengthCm: z.number().gt(0).max(250).optional(),
  lengthMethod: z.enum(['measured', 'estimated']).optional(),
  weightG: z.number().gt(0).max(100000).optional(),
  weightMethod: z.enum(['weighed', 'estimated', 'calculated']).optional(),
  released: z.enum(['released', 'kept']).optional(),
  bait: BaitSchema.optional(),
  baitPresetId: id.optional(),
  method: MethodSchema.optional(),
  retrieve: text(120).optional(),
  depthFishedM: z.number().min(0).max(300).optional(),
  gear: text(300).optional(),
  conditions: ConditionsSchema.optional(),
  /** automatisch geholt, Modellwert (domain/weather.ts) */
  weather: WeatherSnapshotSchema.optional(),
  /** automatisch geholt: Wasserstand am nächsten Pegel zum Fangzeitpunkt (domain/gauges.ts) */
  gauge: GaugeSnapshotSchema.optional(),
  notes: text(4000).optional(),
  photoIds: z.array(id).optional(),
  legacy: LegacySchema.optional(),
})
  // Nur ein gelandeter Fisch kann gemessen oder gewogen sein (TEST_PLAN CAT-3).
  .refine((c) => c.outcome === 'caught' || (c.lengthMethod !== 'measured' && c.weightMethod !== 'weighed'), {
    message: 'Messwerte (gemessen/gewogen) gibt es nur bei einem gelandeten Fang.',
    path: ['outcome'],
  })
  .refine((c) => c.outcome === 'contact' || c.contactDetail === undefined, {
    message: 'Details zum Kontakt nur bei einem Fischkontakt.',
    path: ['contactDetail'],
  });

export const SessionSchema = MetaSchema.extend({
  startAt: isoDateTime,
  endAt: isoDateTime.optional(),
  tz: text(60),
  ...WaterRefSchema,
  title: text(120).optional(),
  notes: text(4000).optional(),
  /** Pausen (aktive Angelzeit); `to` fehlt nur bei der laufenden Pause einer laufenden Session */
  pauses: z.array(z.object({ from: isoDateTime, to: isoDateTime.optional() })).optional(),
  defaults: z.object({ method: MethodSchema.optional(), baitPresetId: id.optional() }).optional(),
  /** Letzte Antwort „Ja, ich angle noch“ auf die Nachfrage nach 5 Stunden; die nächste Nachfrage zählt ab hier */
  stillFishingAt: isoDateTime.optional(),
  /** Gemeinsame Session auf dem Server (Paket 8a); fehlt = nur eigene Session */
  groupId: id.optional(),
  legacy: LegacySchema.optional(),
})
  .refine((s) => !s.endAt || Date.parse(s.endAt) >= Date.parse(s.startAt), {
    message: 'Das Ende einer Session liegt vor ihrem Beginn.',
    path: ['endAt'],
  })
  .refine((s) => pauseIssue(s) === undefined, {
    message: 'Pausen müssen innerhalb der Session liegen und dürfen sich nicht überschneiden.',
    path: ['pauses'],
  });

export const PhotoMetaSchema = MetaSchema.extend({
  mime: z.enum(['image/jpeg', 'image/webp', 'image/png']),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  bytes: z.number().int().min(0),
  ownerType: z.enum(['catch', 'place', 'post', 'profile', 'paper']),
  ownerId: id,
});
export const PhotoSchema = PhotoMetaSchema.extend({
  blob: z.instanceof(Blob),
  thumb: z.instanceof(Blob).optional(),
});

export const BaitPresetSchema = MetaSchema.extend({
  label: text(120).min(1),
  bait: BaitSchema,
  method: MethodSchema.optional(),
});

/** Angeltermin im Kalender (Wunsch Nutzer 2026-10-22): geplanter Tag, optional Uhrzeit und Gewässer (für das Wetter). */
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit im Format HH:MM');
export const TripSchema = MetaSchema.extend({
  /** Tag in der Ortszeit `tz` */
  date: localDate,
  from: localTime.optional(),
  to: localTime.optional(),
  tz: text(60),
  ...WaterRefSchema,
  title: text(120).optional(),
  notes: text(2000).optional(),
  /** Eingeladene Freunde (Wunsch Nutzer 2026-11-11): nur zur Anzeige und zum Start; Konto-IDs bleiben auf dem Gerät */
  invited: z
    .array(
      z.object({
        userId: z.string().min(1).max(64),
        name: text(60),
        /** die Einladung ist beim Server angekommen (sonst wird sie beim Öffnen des Kalenders nachgeholt) */
        sent: z.boolean().optional(),
      }),
    )
    .max(9)
    .optional(),
  /** Termin stammt aus einer Einladung (Wunsch Nutzer 2026-11-11) */
  invitedBy: z.object({ userId: z.string().min(1).max(64), name: text(60) }).optional(),
  legacy: LegacySchema.optional(),
}).refine((t) => !t.from || !t.to || t.to > t.from, {
  message: 'Das Ende liegt vor dem Beginn.',
  path: ['to'],
});

/**
 * GPS-Route einer Session (Session-Rückblick, Wunsch Nutzer 2026-10-23). Bleibt auf dem Gerät. Abschnitte statt einer
 * Linie: Zwischen zwei Abschnitten wurde nicht aufgezeichnet (App im Hintergrund, Pause, Funkloch) – dort wird nichts
 * verbunden. Punkte: t = Zeit (ms seit 1970), Koordinaten auf 6 Stellen (≈ 0,1 m), acc = Genauigkeit in m.
 */
export const TrackPointSchema = z.object({
  t: z.number().int().min(0),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  acc: z.number().int().min(0).max(1000),
});
export const TrackSchema = MetaSchema.extend({
  sessionId: id,
  segments: z.array(z.array(TrackPointSchema).min(1)).max(2000),
}).refine((tr) => tr.segments.flat().every((p, i, all) => i === 0 || p.t >= (all[i - 1]?.t ?? 0)), {
  message: 'Die Punkte der Route sind nicht zeitlich geordnet.',
  path: ['segments'],
});

/**
 * Eigener Link zur Angelkarte eines Gewässers (Gewässerkarte, Variante C, Wunsch Nutzer 2026-10-25). Bleibt auf dem
 * Gerät. Ein Link je Gewässer; die ID ist `waterlink-<waterId>`.
 */
export const WaterLinkSchema = MetaSchema.extend({
  waterId: id,
  url: z.url({ protocol: /^https?$/ }).max(2000),
  label: text(80).optional(),
});

/**
 * Eigene Regeln eines Gewässers (Paket 9A, Freigabe Nutzer 2026-11-06), z. B. vom Erlaubnisschein abgetippt. Freier
 * Text des Nutzers, nicht von Fangpunkt geprüft; bleibt auf dem Gerät. Je Gewässer einer (ID `waterrules-<waterId>`).
 */
export const WaterRulesSchema = MetaSchema.extend({
  waterId: id,
  text: z.string().trim().min(1).max(2000),
});

/**
 * Angelpapier im Wallet (Wunsch Nutzer 2026-11-16): Fischereischein, Erlaubnisschein/Jahreskarte, Vereinsausweis o. Ä.
 * Bleibt auf dem Gerät und ist Teil der Sicherung. Ohne Ablaufdatum = unbefristet (z. B. Fischereischein auf Lebenszeit).
 * `remind` fehlt = Erinnerung an.
 */
export const PaperKindSchema = z.enum(['license', 'permit', 'membership', 'other']);
export const MAX_PHOTOS_PER_PAPER = 4;
export const PaperSchema = MetaSchema.extend({
  kind: PaperKindSchema,
  title: z.string().trim().min(1).max(120),
  issuer: text(120).optional(),
  number: text(60).optional(),
  validFrom: localDate.optional(),
  validUntil: localDate.optional(),
  remind: z.boolean().optional(),
  notes: text(2000).optional(),
  photoIds: z.array(id).max(MAX_PHOTOS_PER_PAPER).optional(),
}).refine((p) => !p.validFrom || !p.validUntil || p.validUntil >= p.validFrom, {
  message: 'Das Ablaufdatum liegt vor dem Beginn.',
  path: ['validUntil'],
});

/** Höchstzahl Fotos je Beitrag (wie ein Karussell) */
export const MAX_PHOTOS_PER_POST = 10;
export const PROFILE_ID = 'me';

/**
 * Eigenes Profil (Wunsch Nutzer 2026-10-27): Name, Text und Profilbild. Bleibt auf dem Gerät, genau ein Datensatz
 * mit der ID `me`. Wird später mit dem Konto verknüpft (Freunde).
 */
export const ProfileSchema = MetaSchema.extend({
  name: text(40),
  bio: text(300).optional(),
  avatarPhotoId: id.optional(),
  /** Freiwillige Angaben (Paket 11, Masterprompt 6.1) – nur auf dem Gerät, bis es eine Profilansicht für Freunde gibt */
  targetSpecies: z
    .array(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/))
    .max(5)
    .optional(),
  methods: z.array(MethodSchema).max(5).optional(),
  /** Region als Bundesland – nie eine genaue Position */
  region: z.enum(STATE_CODES).optional(),
  /** angeheftete eigene Beiträge (höchstens 3, Reihenfolge = Anzeige) */
  highlightPostIds: z.array(id).max(3).optional(),
});

/** Sichtbarkeit eines Beitrags: „Nur ich“ (Freigabe Nutzer 2026-11-10), Freunde, alle mit Konto */
export const PostVisibilitySchema = z.enum(['private', 'friends', 'public']);
export type PostVisibility = z.infer<typeof PostVisibilitySchema>;

/** Beitrag im Profil: ein oder mehrere Fotos, Text, optional verknüpft mit einem Fang aus dem Fangbuch. */
export const PostSchema = MetaSchema.extend({
  caption: text(2200).optional(),
  photoIds: z.array(id).min(1).max(MAX_PHOTOS_PER_POST),
  catchId: id.optional(),
  /** Fischart und Länge am Beitrag (Paket 7a, freiwillig; beim Posten aus einem Fang vorausgefüllt) */
  speciesId: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,39}$/)
    .optional(),
  lengthCm: z.number().gt(0).max(250).optional(),
  /**
   * Wer den Beitrag (mit Konto) sehen, liken und kommentieren darf: „Nur ich“, Freunde oder alle. Fehlt = noch nicht
   * festgelegt; beim automatischen Übertragen wird daraus „Nur ich“ (Freigabe Nutzer 2026-11-10).
   */
  visibility: PostVisibilitySchema.optional(),
  /** Sichtbarkeit wurde beim Übertragen auf „Nur ich“ gesetzt, weil keine festgelegt war – bitte prüfen */
  visibilityAssumed: z.literal(true).optional(),
  /** Highlight einer gemeinsamen Session (Paket 8b): sichtbar nur für deren Teilnehmer */
  groupId: id.optional(),
  /** Markierte Personen (Wunsch Nutzer 2026-12-29): nur gegenseitig folgende; Stand wird mit dem Konto abgeglichen */
  tags: z.array(PostTagSchema).max(MAX_TAGS).optional(),
  /**
   * Teilen über das Konto (Etappe 2, Wunsch Nutzer 2026-11-03): fehlt = nur auf diesem Gerät,
   * `pending` = soll hochgeladen werden, `shared` = auf dem Server, `unshare` = soll vom Server entfernt werden
   */
  share: z.enum(['pending', 'shared', 'unshare']).optional(),
  /** Stand (`rev`), der zuletzt auf dem Server angekommen ist */
  sharedRev: z.number().int().min(0).optional(),
  /** Konto, mit dem der Beitrag gesichert ist (fehlt = noch keinem zugeordnet) – nie mit einem anderen Konto hochladen */
  accountId: z.string().min(1).max(64).optional(),
  /** Letzter Fehlschlag beim Übertragen: Verbindung/Server, Tagesgrenze, Fotodatei fehlt auf dem Gerät */
  syncError: z.enum(['failed', 'limited', 'photo_missing']).optional(),
  /** Fehlversuche in Folge und frühester nächster Versuch */
  syncAttempts: z.number().int().min(0).optional(),
  syncRetryAt: isoDateTime.optional(),
});

/** Verfasser: vorerst nur `me` (dieses Gerät); mit dem Konto die Nutzer-ID */
export const LOCAL_AUTHOR = 'me';

/** „Gefällt mir“ an einem Beitrag; je Verfasser höchstens eines (ID `like-<authorId>-<postId>`) */
export const PostLikeSchema = MetaSchema.extend({
  postId: id,
  authorId: id,
});

/** Kommentar an einem Beitrag */
export const PostCommentSchema = MetaSchema.extend({
  postId: id,
  authorId: id,
  text: text(1000).min(1),
});

export type LatLng = z.infer<typeof LatLngSchema>;
export type Meta = z.infer<typeof MetaSchema>;
export type Place = z.infer<typeof PlaceSchema>;
export type PlaceType = z.infer<typeof PlaceTypeSchema>;
export type Catch = z.infer<typeof CatchSchema>;
export type CatchOutcome = z.infer<typeof CatchOutcomeSchema>;
export type Method = z.infer<typeof MethodSchema>;
export type BaitType = z.infer<typeof BaitTypeSchema>;
export type Session = z.infer<typeof SessionSchema>;
export type Photo = z.infer<typeof PhotoSchema>;
export type PhotoMeta = z.infer<typeof PhotoMetaSchema>;
export type BaitPreset = z.infer<typeof BaitPresetSchema>;
export type Trip = z.infer<typeof TripSchema>;
export type Track = z.infer<typeof TrackSchema>;
export type WaterLink = z.infer<typeof WaterLinkSchema>;
export type WaterRules = z.infer<typeof WaterRulesSchema>;
export type Paper = z.infer<typeof PaperSchema>;
export type PaperKind = z.infer<typeof PaperKindSchema>;
export type TrackPoint = z.infer<typeof TrackPointSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type Post = z.infer<typeof PostSchema>;
export type PostLike = z.infer<typeof PostLikeSchema>;
export type PostComment = z.infer<typeof PostCommentSchema>;

/** Alle Entitäten mit eigener Tabelle; Reihenfolge = Import-Reihenfolge (Bezüge zuerst). */
export const ENTITY_SCHEMAS = {
  sessions: SessionSchema,
  places: PlaceSchema,
  baitPresets: BaitPresetSchema,
  catches: CatchSchema,
  trips: TripSchema,
  tracks: TrackSchema,
  waterLinks: WaterLinkSchema,
  waterRules: WaterRulesSchema,
  papers: PaperSchema,
  profiles: ProfileSchema,
  posts: PostSchema,
  postLikes: PostLikeSchema,
  postComments: PostCommentSchema,
} as const;
export type EntityTable = keyof typeof ENTITY_SCHEMAS;
export interface EntityMap {
  sessions: Session;
  places: Place;
  baitPresets: BaitPreset;
  catches: Catch;
  trips: Trip;
  tracks: Track;
  waterLinks: WaterLink;
  waterRules: WaterRules;
  papers: Paper;
  profiles: Profile;
  posts: Post;
  postLikes: PostLike;
  postComments: PostComment;
}
