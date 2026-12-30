import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from './fixtures';
import type { Locator } from '@playwright/test';
import {
  animationsDone,
  collectErrors,
  screenPoint,
  serveWaterFixture,
  tapRendered,
  waitForApp,
} from './helpers';

test.use({ serviceWorkers: 'block' });

const SUPABASE = 'https://sgnyymciwnwjgvojptwu.supabase.co';
/** 1×1-PNG für Fotos aus dem Speicher */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const EXP = Math.floor(Date.now() / 1000) + 3600;
const TOKEN = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u-1', exp: EXP, role: 'authenticated', aud: 'authenticated', email: 'max@example.de' })}.sig`;

/** Nachgebildeter Supabase-Server: Auth (Code) und REST (profiles, Funktionen) – der echte wird nie gerufen. */
type FakeFriend = {
  request_id: string;
  user_id: string;
  username: string;
  display_name: string;
  status: 'pending' | 'accepted';
  direction: 'incoming' | 'outgoing';
  badges: string[];
  since: string;
};

async function fakeSupabase(
  page: Page,
  badges: string[] = [],
  friends: FakeFriend[] = [],
  feed: unknown[] = [],
  spots: Record<string, unknown>[] = [],
) {
  const calls: string[] = [];
  // Folgen (Paket C): aus den Freundschaften der Vorgabe – Freund = folgen sich gegenseitig
  type FakeFollow = Omit<FakeFriend, 'request_id' | 'direction'> & { direction: 'follower' | 'following' };
  const follows: FakeFollow[] = friends.flatMap((f): FakeFollow[] => {
    const base = {
      user_id: f.user_id,
      username: f.username,
      display_name: f.display_name,
      badges: f.badges,
      since: f.since,
    };
    return f.status === 'accepted'
      ? [
          { ...base, direction: 'follower', status: 'accepted' },
          { ...base, direction: 'following', status: 'accepted' },
        ]
      : [{ ...base, direction: f.direction === 'incoming' ? 'follower' : 'following', status: 'pending' }];
  });
  const followState = { isPrivate: true };
  const reports: Record<string, unknown>[] = [];
  const blocks: { user_id: string; username: string; display_name: string }[] = [];
  // Gefällt mir / Kommentare (Wunsch Nutzer 2026-11-04): je Beitrag Anzahl fremder Likes, eigener Like, Kommentare
  const likes = new Map<string, { others: number; mine: boolean }>();
  // Moderationsbereich: vom Test vorher befüllt
  const mod = {
    moderator: false,
    /** Pop-up für neue Meldungen: nur wenn der Test es will (sonst „keine offenen Meldungen“) */
    alerts: false,
    reports: [] as Record<string, unknown>[],
    content: new Map<string, Record<string, unknown>>(),
    users: new Map<string, Record<string, unknown>>(),
    log: [] as { action: string; who: unknown; detail: unknown; report?: unknown }[],
    /** ausgeblendete Beiträge → Grund */
    hidden: new Map<string, string>(),
    /** Nutzerverwaltung: Verwarnungen, Founder (E-Mail-Suche), Konten mit E-Mail, letzte Passwort-Anmeldung */
    warnings: [] as Record<string, unknown>[],
    founder: false,
    emails: new Map<string, string>(),
    passwordAt: 0,
    /** Verwaltung: gesperrte Nutzernamen, Statistik-Antworten je Zeitraum */
    names: [] as { pattern: string; kind: string; note: string | null }[],
    statsCalls: [] as number[],
    /** Community-Regeln: Fassungen (neueste zuletzt) und Zustimmungen dieses Kontos */
    rules: [
      {
        version: 1,
        intro:
          'Fangpunkt lebt davon, dass sich alle wohlfühlen. Mit einem Konto hältst du dich an diese Regeln:',
        items: [
          'Keine beleidigenden, bedrohenden oder diskriminierenden Inhalte.',
          'Keine Nacktheit, keine Gewalt, keine Tierquälerei und keine anstößigen Bilder.',
          'Kein Spam und keine Werbung.',
          'Nur eigene Fotos und keine Daten anderer ohne deren Zustimmung.',
          'Verstöße können gemeldet werden. Wir prüfen jede Meldung innerhalb von 24 Stunden und löschen unzulässige Inhalte; wer gegen die Regeln verstößt, wird ausgeschlossen.',
        ],
        summary: null as string | null,
        published_at: '2026-11-03T00:00:00Z',
      },
    ],
    consents: [] as number[],
    /** Einsprüche: Schlüssel → Stand; eingegangene Einsprüche */
    appealTokens: new Map<string, { user: string; used: boolean }>(),
    appeals: [] as Record<string, unknown>[],
    /** Feedback-Bögen (Wunsch Nutzer 2026-11-29) */
    feedback: [] as Record<string, unknown>[],
  };
  const comments: {
    id: string;
    post_id: string;
    author_id: string;
    username: string;
    display_name: string;
    badges: string[];
    body: string;
    created_at: string;
  }[] = [];
  const storage = new Map<string, number>();
  // Cloud-Sicherung: Zeilen (kind:id → Zeile), Dateien im Speicher „backups“ (Pfad → Bytes), laufende rev
  const cloud = {
    rows: new Map<string, Record<string, unknown> & { rev: number }>(),
    files: new Map<string, Buffer>(),
    rev: 0,
    /** Fehler für backup_put vorgeben (z. B. 'backup_quota') */
    fail: undefined as string | undefined,
  };
  // Profilbilder (Paket 2b): Nutzer-ID → Pfad im Speicher „avatars“
  const avatars = new Map<string, string>();
  // Lesezeichen (Paket 7b): gespeicherte Beitrags-IDs in Reihenfolge des Speicherns
  const saves: string[] = [];
  // Markierungen (Wunsch Nutzer 2026-12-29): Aufrufe von set_post_tags/remove_post_tag, Zeilen für post_tags_for,
  // Beiträge für tagged_posts
  const tagging = {
    set: [] as { post: string; tags: { user: string; photo: number; x: number; y: number }[] }[],
    removed: [] as { post: string; who: string }[],
    rows: [] as Record<string, unknown>[],
    tagged: [] as Record<string, unknown>[],
  };
  // Gemeinsame Sessions (Paket 8a): Sessions aus Sicht von u-1, Teilnehmer je Session, Antworten
  type GroupMemberRow = {
    user_id: string;
    username: string;
    display_name: string;
    status: string;
    is_host: boolean;
  };
  const group = {
    sessions: [] as Record<string, unknown>[],
    members: new Map<string, GroupMemberRow[]>(),
    responses: [] as { session: string; accept: boolean }[],
    ended: [] as string[],
    left: [] as string[],
    /** Rückblick: Kennzahlen je Session (Zeilen wie group_session_stats_list) und die Uploads von Kevin */
    stats: new Map<string, Record<string, unknown>[]>(),
    statUploads: [] as { session: string; stats: Record<string, unknown> }[],
    /** Angeltermin (2026-11-11): Einladungen, Starts und offene Start-Anfragen an Kevin */
    tripInvites: [] as {
      trip: string;
      users: string[];
      title: string | null;
      water_name: string | null;
      trip_date: string;
    }[],
    tripStarts: [] as { title: string | null; water_name: string | null; users: string[]; id: string }[],
    startRequests: [] as Record<string, unknown>[],
    /** Termin-Einladungen: Zeilen von my_trip_invites an Kevin, Antworten an Kevins Termine, seine Zu-/Absagen */
    myTripInvites: [] as Record<string, unknown>[],
    tripStatuses: [] as Record<string, unknown>[],
    tripResponses: [] as { trip: string; accept: boolean }[],
    spotLinks: [] as Record<string, unknown>[],
    spotLinkResponses: [] as { link: string; accept: boolean }[],
    spotLinkOffers: [] as string[],
    spotLinkEnds: [] as string[],
    spotLinkJoins: [] as string[],
    unsharedPlaces: [] as string[],
    tripCancels: [] as string[],
    /** Mitteilungen (2026-11-11): Zeilen von my_notifications an Kevin, Zahl der Aufrufe zum Markieren */
    notifications: [] as Record<string, unknown>[],
    notificationsRead: 0,
    notificationDeletes: [] as string[],
    notificationClears: 0,
    /** Pause/Weiter/Ende (2026-11-21): Zeilen von my_session_signals an Kevin, seine Meldungen und Antworten */
    signals: [] as Record<string, unknown>[],
    signalSent: [] as { session: string; what: string }[],
    signalAnswers: [] as { signal: string; accept: boolean }[],
  };
  // Angler entdecken (2026-11-13): Zeilen von suggest_anglers, Ausgeblendete, Einstellungen, Region und Gewässer auf dem Server
  const suggest = {
    list: [] as Record<string, unknown>[],
    dismissed: [] as string[],
    prefs: { discoverable: true, waters_on: true },
    region: undefined as { lat: number; lng: number } | undefined,
    waters: [] as { id: string; name: string }[],
    waterUploads: 0,
    asked: 0,
  };
  // Paket 12: Profile anderer (per Nutzername), Suchtreffer, eigene Angaben auf dem Server
  const people = {
    profiles: new Map<string, Record<string, unknown>>(),
    extras: [] as Record<string, unknown>[],
    searches: [] as string[],
    /** Erfolge (Paket B): Zeilen von user_achievements je Konto, Uploads und eigene Sichtbarkeit */
    achievements: new Map<string, Record<string, unknown>[]>(),
    achUploads: [] as Record<string, string>[],
    achVisibility: 'friends',
    /** Fischdex (Wunsch Nutzer 2026-11-29): Zeilen von user_dex je Konto, Uploads und eigene Sichtbarkeit */
    dex: new Map<string, Record<string, unknown>[]>(),
    dexUploads: [] as { species: string; year: number }[][],
    dexVisibility: 'friends',
  };
  const posts = new Map<
    string,
    { id: string; caption: string | null; visibility: string; photo_paths: string[] }
  >();
  let profile: { id: string; username: string; display_name: string } | null = null;
  const user = {
    id: 'u-1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'max@example.de',
    user_metadata: { has_password: true } as Record<string, unknown>,
  };
  // Konten mit Passwort (Anmeldung seit 2026-11-10): E-Mail → Passwort, bestätigt?
  const logins = new Map<string, { password: string; confirmed: boolean }>();
  const session = () => ({
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'r-1',
    user,
  });
  const exp = EXP;
  const token = TOKEN;
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route(`${SUPABASE}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const key = `${req.method()} ${url.pathname}`;
    calls.push(key);
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    // Feed (Etappe 3): zeitlich begrenzte Foto-Adressen und die Fotos selbst
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      if (req.method() === 'POST') {
        const { paths } = req.postDataJSON() as { paths?: string[] };
        // eine Adresse (Gegenprobe nach dem Veröffentlichen): nur, wenn die Datei da ist
        if (!paths) {
          const path = url.pathname.slice('/storage/v1/object/sign/post-photos/'.length);
          return storage.has(path)
            ? json(route, { signedURL: `/object/sign/post-photos/${path}?token=t` })
            : json(route, { statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
        }
        return json(
          route,
          paths.map((path) => ({ path, signedURL: `/object/sign/post-photos/${path}?token=t`, error: null })),
        );
      }
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    }
    // Cloud-Sicherung: Speicher „backups“
    if (url.pathname.startsWith('/storage/v1/object/backups/') || url.pathname === '/storage/v1/object/backups') {
      const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/backups/'.length));
      if (req.method() === 'POST' || req.method() === 'PUT') {
        cloud.files.set(path, req.postDataBuffer() ?? Buffer.alloc(0));
        return json(route, { Key: `backups/${path}` });
      }
      if (req.method() === 'GET')
        return cloud.files.has(path)
          ? route.fulfill({ status: 200, contentType: 'application/octet-stream', body: cloud.files.get(path) as Buffer })
          : json(route, { statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
      if (req.method() === 'DELETE') {
        const { prefixes } = req.postDataJSON() as { prefixes: string[] };
        prefixes.forEach((k) => cloud.files.delete(k));
        return json(route, []);
      }
    }
    if (url.pathname === '/storage/v1/object/list/backups') {
      const { prefix } = req.postDataJSON() as { prefix: string };
      const names = [...cloud.files.keys()]
        .filter((k) => k.startsWith(`${prefix}/`))
        .map((k) => ({ name: k.slice(prefix.length + 1) }));
      return json(route, names);
    }
    // Fotospeicher (Etappe 2): hochladen, auflisten, löschen
    if (url.pathname.startsWith('/storage/v1/object/')) {
      const rest = url.pathname.slice('/storage/v1/object/'.length);
      if (req.method() === 'POST' && rest.startsWith('list/')) {
        const { prefix: folder } = req.postDataJSON() as { prefix: string };
        // Profilbilder liegen mit Speichernamen davor, Beitragsfotos ohne
        const prefix = rest === 'list/avatars' ? `avatars/${folder}` : folder;
        const seededPaths = feed.flatMap((r) => (r as { photo_paths?: string[] }).photo_paths ?? []);
        const names = [...storage.keys(), ...seededPaths]
          .filter((k) => k.startsWith(`${prefix}/`))
          .map((k) => k.slice(prefix.length + 1).split('/')[0] as string);
        return json(
          route,
          [...new Set(names)].map((name) => ({ name })),
        );
      }
      if (req.method() === 'POST' || req.method() === 'PUT') {
        storage.set(rest.replace(/^post-photos\//, ''), (req.postDataBuffer() ?? Buffer.alloc(0)).length);
        return json(route, { Key: rest });
      }
      if (req.method() === 'GET' && rest.startsWith('post-photos/')) {
        const path = rest.slice('post-photos/'.length);
        // auch Fotos der vorgegebenen Server-Beiträge (feed) liegen „im Speicher“
        const seeded = feed.some((r) => ((r as { photo_paths?: string[] }).photo_paths ?? []).includes(path));
        return storage.has(path) || seeded
          ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
          : json(route, { statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
      }
      if (req.method() === 'DELETE') {
        const { prefixes } = req.postDataJSON() as { prefixes: string[] };
        prefixes.forEach((k) => storage.delete(rest === 'avatars' ? `avatars/${k}` : k));
        return json(route, []);
      }
    }
    if (url.pathname === '/rest/v1/posts') {
      const id = url.searchParams.get('id')?.replace('eq.', '');
      // Wie der echte Server: Anlegen/Upsert direkt auf der Tabelle braucht Spaltenrechte, die es nicht gibt
      // (der Fehler, der Beiträge nie ankommen ließ) – nur publish_post legt an
      if (req.method() === 'POST')
        return json(route, { code: '42501', message: 'permission denied for table posts' }, 403);
      if (req.method() === 'PATCH' && id) {
        const b = req.postDataJSON() as { caption: string | null; visibility: string };
        const cur = posts.get(id);
        if (cur) posts.set(id, { ...cur, ...b });
        return route.fulfill({ status: 204 });
      }
      if (req.method() === 'DELETE' && id) {
        posts.delete(id);
        return route.fulfill({ status: 204 });
      }
    }
    switch (key) {
      case 'POST /auth/v1/signup': {
        const b = req.postDataJSON() as { email: string; password: string; data?: Record<string, unknown> };
        logins.set(b.email, { password: b.password, confirmed: false });
        // Bestätigung nötig: nur der Nutzer, keine Anmeldung
        return json(route, { ...user, email: b.email, identities: [{}], user_metadata: b.data ?? {} });
      }
      case 'POST /auth/v1/token': {
        const b = req.postDataJSON() as { email?: string; password?: string };
        const l = logins.get(b.email ?? '');
        if (!l || l.password !== b.password)
          return json(
            route,
            { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' },
            400,
          );
        if (!l.confirmed)
          return json(
            route,
            { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' },
            400,
          );
        user.email = b.email ?? user.email;
        // Zeitpunkt der Passwort-Anmeldung (wie amr im Token; dauerhafte Sperre verlangt ihn frisch)
        mod.passwordAt = Date.now();
        return json(route, session());
      }
      case 'POST /auth/v1/resend':
      case 'POST /auth/v1/recover':
        return json(route, {});
      case 'POST /auth/v1/verify': {
        const body = req.postDataJSON() as { token: string; email?: string; type?: string };
        if (body.token !== '123456')
          return json(
            route,
            { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' },
            403,
          );
        const l = logins.get(body.email ?? '');
        if (l) l.confirmed = true;
        if (body.email) user.email = body.email;
        return json(route, session());
      }
      case 'PUT /auth/v1/user': {
        const b = req.postDataJSON() as { password?: string; email?: string; data?: Record<string, unknown> };
        if (b.password) logins.set(user.email, { password: b.password, confirmed: true });
        if (b.data) user.user_metadata = { ...user.user_metadata, ...b.data };
        return json(route, { ...user, ...(b.email ? { new_email: b.email } : {}) });
      }
      case 'GET /auth/v1/user':
        return json(route, user);
      case 'POST /auth/v1/logout':
        return route.fulfill({ status: 204 });
      case 'GET /rest/v1/profiles':
        return json(route, single ? profile : profile ? [profile] : []);
      case 'POST /rest/v1/rpc/username_available': {
        const { name } = req.postDataJSON() as { name: string };
        return json(route, name !== 'hecht');
      }
      case 'POST /rest/v1/profiles': {
        const b = req.postDataJSON() as { id: string; username: string; display_name: string };
        profile = { id: b.id, username: b.username, display_name: b.display_name };
        return json(route, single ? profile : [profile], 201);
      }
      case 'PATCH /rest/v1/profiles': {
        const b = req.postDataJSON() as { display_name: string };
        profile = { ...(profile as NonNullable<typeof profile>), display_name: b.display_name };
        return json(route, single ? profile : [profile]);
      }
      case 'GET /rest/v1/user_badges':
        return json(
          route,
          badges.map((badge) => ({ badge })),
        );
      case 'POST /rest/v1/rpc/feed':
        return json(
          route,
          feed.filter((p) => !(p as { stranger?: boolean }).stranger),
        );
      case 'POST /rest/v1/rpc/discover_feed':
        return json(
          route,
          feed.filter((p) => (p as { visibility?: string }).visibility === 'public'),
        );
      case 'POST /rest/v1/rpc/my_friends':
        return json(route, friends);
      case 'POST /rest/v1/rpc/my_follows':
        return json(route, follows);
      case 'POST /rest/v1/rpc/my_follow_counts':
        return json(route, [
          {
            followers: follows.filter((f) => f.direction === 'follower' && f.status === 'accepted').length,
            following: follows.filter((f) => f.direction === 'following' && f.status === 'accepted').length,
            requests: follows.filter((f) => f.direction === 'follower' && f.status === 'pending').length,
          },
        ]);
      case 'POST /rest/v1/rpc/follow_user': {
        const { name } = req.postDataJSON() as { name: string };
        if (name === 'gibtsnicht') return json(route, { code: 'P0001', message: 'not_found' }, 400);
        const known = people.profiles.get(name);
        const userId = String(known?.user_id ?? `u-${name}`);
        if (follows.some((f) => f.user_id === userId && f.direction === 'following'))
          return json(route, 'already');
        const open = known?.is_private === false;
        follows.push({
          user_id: userId,
          username: name,
          display_name: String(known?.display_name ?? name),
          badges: [],
          since: '2026-11-04T10:00:00Z',
          direction: 'following',
          status: open ? 'accepted' : 'pending',
        });
        if (known) known.relation = open ? 'following' : 'requested';
        return json(route, open ? 'following' : 'requested');
      }
      case 'POST /rest/v1/rpc/unfollow_user':
      case 'POST /rest/v1/rpc/remove_follower': {
        const { other } = req.postDataJSON() as { other: string };
        const dir = key.endsWith('unfollow_user') ? 'following' : 'follower';
        const i = follows.findIndex((f) => f.user_id === other && f.direction === dir);
        if (i >= 0) follows.splice(i, 1);
        if (dir === 'following')
          for (const pr of people.profiles.values())
            if (String(pr.user_id ?? '') === other) pr.relation = 'none';
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/respond_follow_request': {
        const { other, accept } = req.postDataJSON() as { other: string; accept: boolean };
        const i = follows.findIndex(
          (f) => f.user_id === other && f.direction === 'follower' && f.status === 'pending',
        );
        if (i < 0) return json(route, { code: 'P0001', message: 'not_found' }, 400);
        if (accept) (follows[i] as FakeFollow).status = 'accepted';
        else follows.splice(i, 1);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/my_account_private':
        return json(route, followState.isPrivate);
      case 'POST /rest/v1/rpc/set_account_private': {
        followState.isPrivate = (req.postDataJSON() as { v: boolean }).v;
        if (!followState.isPrivate)
          for (const f of follows) if (f.direction === 'follower') f.status = 'accepted';
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/send_friend_request': {
        const { name } = req.postDataJSON() as { name: string };
        if (name === 'gibtsnicht') return json(route, { code: 'P0001', message: 'not_found' }, 400);
        const back = friends.find((f) => f.username === name && f.direction === 'incoming');
        if (back) {
          back.status = 'accepted';
          return json(route, 'accepted');
        }
        friends.push({
          request_id: `r-${name}`,
          user_id: `u-${name}`,
          username: name,
          display_name: name,
          status: 'pending',
          direction: 'outgoing',
          badges: [],
          since: '2026-11-04T10:00:00Z',
        });
        return json(route, 'sent');
      }
      case 'POST /rest/v1/rpc/respond_friend_request': {
        const { request, accept } = req.postDataJSON() as { request: string; accept: boolean };
        const i = friends.findIndex((f) => f.request_id === request);
        if (accept) (friends[i] as FakeFriend).status = 'accepted';
        else friends.splice(i, 1);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/remove_friend': {
        const { other } = req.postDataJSON() as { other: string };
        friends.splice(
          friends.findIndex((f) => f.user_id === other),
          1,
        );
        return route.fulfill({ status: 204 });
      }
      // Spots teilen (Etappe 4)
      case 'POST /rest/v1/rpc/my_shared_spots':
        return json(route, spots);
      case 'POST /rest/v1/rpc/share_spot': {
        const b = req.postDataJSON() as Record<string, unknown>;
        const friend = friends.find((f) => f.user_id === b.recipient);
        if (b.recipient && friend?.status !== 'accepted')
          return json(route, { code: 'P0001', message: 'not_friends' }, 400);
        const old = spots.findIndex(
          (x) =>
            x.direction === 'outgoing' && x.place_id === b.place && (x.recipient_id ?? null) === b.recipient,
        );
        const row = {
          id: old >= 0 ? spots[old]?.id : `s-${spots.length + 1}`,
          place_id: b.place,
          direction: 'outgoing',
          owner_id: 'u-1',
          owner_username: profile?.username ?? '',
          owner_display_name: profile?.display_name ?? '',
          owner_badges: badges,
          recipient_id: b.recipient ?? null,
          recipient_username: friend?.username ?? null,
          recipient_display_name: friend?.display_name ?? null,
          place_type: b.kind,
          name: b.spot_name ?? null,
          note: b.spot_note ?? null,
          lat: b.spot_lat,
          lng: b.spot_lng,
          updated_at: new Date().toISOString(),
        };
        if (old >= 0) spots[old] = row;
        else spots.push(row);
        return json(route, row.id);
      }
      case 'POST /rest/v1/rpc/unshare_spot': {
        const { spot } = req.postDataJSON() as { spot: string };
        const i = spots.findIndex((x) => x.id === spot && x.direction === 'outgoing');
        if (i >= 0) spots.splice(i, 1);
        return route.fulfill({ status: 204 });
      }
      // Melden/Blockieren (Etappe 5)
      case 'POST /rest/v1/rpc/report_content':
        reports.push(req.postDataJSON() as Record<string, unknown>);
        return json(route, `r-${reports.length}`);
      case 'POST /rest/v1/rpc/block_user': {
        const { other } = req.postDataJSON() as { other: string };
        const f = friends.find((x) => x.user_id === other);
        blocks.push({
          user_id: other,
          username: f?.username ?? other,
          display_name: f?.display_name ?? other,
        });
        if (f) friends.splice(friends.indexOf(f), 1);
        for (let i = follows.length - 1; i >= 0; i--) if (follows[i]?.user_id === other) follows.splice(i, 1);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/unblock_user': {
        const { other } = req.postDataJSON() as { other: string };
        blocks.splice(
          blocks.findIndex((b) => b.user_id === other),
          1,
        );
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/my_blocks':
        return json(route, blocks);
      case 'POST /rest/v1/rpc/post_reactions': {
        const { posts: ids } = req.postDataJSON() as { posts: string[] };
        return json(
          route,
          ids.map((id) => {
            const l = likes.get(id) ?? { others: 0, mine: false };
            return {
              post_id: id,
              like_count: l.others + (l.mine ? 1 : 0),
              liked: l.mine,
              comment_count: comments.filter((c) => c.post_id === id).length,
            };
          }),
        );
      }
      case 'POST /rest/v1/rpc/toggle_like': {
        const { post } = req.postDataJSON() as { post: string };
        const l = likes.get(post) ?? { others: 0, mine: false };
        likes.set(post, { ...l, mine: !l.mine });
        return json(route, !l.mine);
      }
      case 'POST /rest/v1/rpc/post_comment_list': {
        const { post } = req.postDataJSON() as { post: string };
        const owner = feed.find((x) => (x as { id: string }).id === post) as
          { author_id: string } | undefined;
        return json(
          route,
          comments
            .filter((c) => c.post_id === post)
            .map((c) => ({
              ...c,
              can_delete: c.author_id === 'u-1' || owner?.author_id === 'u-1' || !owner,
            })),
        );
      }
      case 'POST /rest/v1/rpc/add_comment': {
        const { post, body } = req.postDataJSON() as { post: string; body: string };
        comments.push({
          id: `c-${comments.length + 1}`,
          post_id: post,
          author_id: 'u-1',
          username: profile?.username ?? '',
          display_name: profile?.display_name ?? '',
          badges,
          body,
          created_at: new Date(Date.now() + comments.length).toISOString(),
        });
        return json(route, `c-${comments.length}`);
      }
      case 'POST /rest/v1/rpc/delete_comment': {
        const { comment } = req.postDataJSON() as { comment: string };
        const i = comments.findIndex((c) => c.id === comment);
        if (i >= 0) comments.splice(i, 1);
        return route.fulfill({ status: 204 });
      }
      // Moderationsbereich
      case 'POST /rest/v1/rpc/is_moderator':
        return json(route, mod.moderator);
      case 'POST /rest/v1/rpc/mod_reports': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const { state } = req.postDataJSON() as { state: string };
        return json(
          route,
          mod.reports.filter((r) => state === 'all' || r.status === state),
        );
      }
      case 'POST /rest/v1/rpc/mod_overview': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        return json(route, [
          {
            open_reports: mod.reports.filter((r) => r.status === 'open').length,
            done_today: mod.log.filter((l) => l.action === 'resolve').length,
            banned_now: [...mod.users.values()].filter((u) => u.banned).length,
            new_users_7d: 2,
          },
        ]);
      }
      case 'POST /rest/v1/rpc/mod_alert_summary': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const open = mod.alerts
          ? mod.reports
              .filter((r) => r.status === 'open')
              .sort((a, b) => Date.parse(String(a.created_at)) - Date.parse(String(b.created_at)))
          : [];
        const newest = open.at(-1);
        return json(route, [
          {
            open_count: open.length,
            oldest_at: open[0]?.created_at ?? null,
            newest_id: newest?.id ?? null,
            newest_at: newest?.created_at ?? null,
            newest_type: newest?.target_type ?? null,
            newest_reason: newest?.reason ?? null,
          },
        ]);
      }
      // Meldungsverwaltung: neue Liste ohne meldende Person, Stand, Ausblenden, Verlauf
      case 'POST /rest/v1/rpc/mod_reports2': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const { state } = req.postDataJSON() as { state: string };
        return json(
          route,
          mod.reports
            .filter((r) => state === 'all' || r.status === state)
            .map((full) => {
              const r = { ...full };
              delete r.reporter;
              delete r.reporter_name;
              return r;
            })
            .map((r) => ({
              ...r,
              same_target: mod.reports.filter((x) => x.target_id === r.target_id).length,
              target_hidden: mod.hidden.has(String(r.target_id)),
            })),
        );
      }
      case 'POST /rest/v1/rpc/mod_set_report_status': {
        const b = req.postDataJSON() as { report: string; new_status: string; note: string | null };
        const r = mod.reports.find((x) => x.id === b.report);
        if (!r) return json(route, { code: 'P0001', message: 'not_found' }, 400);
        r.status = b.new_status;
        const action =
          b.new_status === 'done' ? 'resolve' : b.new_status === 'in_progress' ? 'in_progress' : 'reopen';
        mod.log.push({ action, who: r.target_user, detail: b.note, report: b.report });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_report_reporter': {
        const b = req.postDataJSON() as { report: string };
        const r = mod.reports.find((x) => x.id === b.report);
        mod.log.push({ action: 'view_reporter', who: r?.target_user, detail: null, report: b.report });
        return json(
          route,
          r ? [{ reporter: r.reporter, display_name: r.reporter_name, username: 'ben' }] : [],
        );
      }
      case 'POST /rest/v1/rpc/mod_report_log': {
        const b = req.postDataJSON() as { report: string };
        return json(
          route,
          mod.log
            .filter((l) => l.report === b.report)
            .map((l) => ({
              action: l.action,
              detail: l.detail,
              created_at: '2026-11-05T12:00:00Z',
              moderator_name: 'Kevin',
            })),
        );
      }
      case 'POST /rest/v1/rpc/mod_post_state': {
        const b = req.postDataJSON() as { post: string };
        if (!mod.content.has(b.post)) return json(route, []);
        const reason = mod.hidden.get(b.post);
        return json(route, [
          { hidden_at: reason ? '2026-11-10T10:00:00Z' : null, hidden_reason: reason ?? null },
        ]);
      }
      case 'POST /rest/v1/rpc/mod_hide_post': {
        const b = req.postDataJSON() as { post: string; report: string | null; reason: string };
        if (!b.reason.trim()) return json(route, { code: 'P0001', message: 'no_reason' }, 400);
        mod.hidden.set(b.post, b.reason);
        mod.log.push({
          action: 'hide_post',
          who: mod.content.get(b.post)?.author,
          detail: b.reason,
          report: b.report,
        });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_restore_post': {
        const b = req.postDataJSON() as { post: string; report: string | null; note: string | null };
        mod.hidden.delete(b.post);
        mod.log.push({
          action: 'restore_post',
          who: mod.content.get(b.post)?.author,
          detail: b.note,
          report: b.report,
        });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_content': {
        const { target } = req.postDataJSON() as { target: string };
        const c = mod.content.get(target);
        return json(route, c ? [c] : []);
      }
      case 'POST /rest/v1/rpc/mod_user': {
        const { who } = req.postDataJSON() as { who: string };
        const u = mod.users.get(who);
        return json(route, u ? [u] : []);
      }
      case 'POST /rest/v1/rpc/mod_user_content':
        return json(route, []);
      case 'POST /rest/v1/rpc/mod_user_log': {
        const { who } = req.postDataJSON() as { who: string };
        return json(
          route,
          mod.log
            .filter((l) => l.who === who)
            .map((l) => ({
              action: l.action,
              detail: l.detail,
              created_at: '2026-11-05T12:00:00Z',
              moderator_name: 'Kevin',
            })),
        );
      }
      case 'POST /rest/v1/rpc/mod_delete_content': {
        const b = req.postDataJSON() as {
          kind: string;
          target: string;
          note: string | null;
          report: string | null;
        };
        if (!b.note?.trim()) return json(route, { code: 'P0001', message: 'no_reason' }, 400);
        const c = mod.content.get(b.target);
        mod.content.delete(b.target);
        mod.log.push({ action: `delete_${b.kind}`, who: c?.author, detail: b.note, report: b.report });
        return route.fulfill({ status: 204 });
      }
      // Nutzerverwaltung: Liste/Suche wie mod_users, Verwarnungen
      case 'POST /rest/v1/rpc/mod_users': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const b = req.postDataJSON() as { q: string; filter: string; before: string | null };
        const q = b.q.trim();
        const active = (id: unknown) => mod.warnings.filter((w) => w.user_id === id && w.active).length;
        let list = [...mod.users.values()];
        if (/^[^@\s]+@[^@\s]+$/.test(q)) {
          if (!mod.founder) return json(route, { code: 'P0001', message: 'email_not_allowed' }, 400);
          const id = mod.emails.get(q.toLowerCase());
          mod.log.push({ action: 'search_email', who: id, detail: id ? null : 'kein Treffer' });
          list = list.filter((u) => u.user_id === id);
        } else if (q) {
          const t = q.replace(/^@/, '').toLowerCase();
          list = list.filter(
            (u) =>
              u.user_id === q ||
              String(u.username).toLowerCase().includes(t) ||
              String(u.display_name).toLowerCase().includes(t),
          );
        }
        if (b.filter === 'banned') list = list.filter((u) => u.banned);
        if (b.filter === 'reported') list = list.filter((u) => Number(u.reports_against) > 0);
        if (b.filter === 'warned') list = list.filter((u) => active(u.user_id) > 0);
        return json(
          route,
          list.map((u) => ({
            user_id: u.user_id,
            username: u.username,
            display_name: u.display_name,
            joined: u.joined,
            banned: u.banned,
            ban_until: u.ban_until,
            reports_against: u.reports_against,
            open_reports: mod.reports.filter((r) => r.target_user === u.user_id && r.status !== 'done')
              .length,
            active_warnings: active(u.user_id),
          })),
        );
      }
      // Verwaltung: Rollen, gesperrte Nutzernamen, Protokoll, Statistik
      case 'POST /rest/v1/rpc/mod_my_role':
        return json(route, mod.moderator ? (mod.founder ? 'founder' : 'moderator') : null);
      case 'POST /rest/v1/rpc/mod_roles':
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        return json(route, [
          {
            user_id: 'u-1',
            username: 'kevin',
            display_name: 'Kevin',
            role: mod.founder ? 'founder' : 'moderator',
            since: '2026-11-04T10:00:00Z',
          },
          {
            user_id: 'u-mod2',
            username: 'lena',
            display_name: 'Lena',
            role: 'moderator',
            since: '2026-11-08T10:00:00Z',
          },
        ]);
      case 'POST /rest/v1/rpc/mod_blocked_usernames':
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        return json(
          route,
          mod.names.map((n) => ({
            ...n,
            created_at: '2026-11-10T12:00:00Z',
            moderator_name: 'Kevin',
            matches: [...mod.users.values()].filter((u) => {
              const k = String(u.username).replace(/[._]/g, '');
              return n.kind === 'exact' ? k === n.pattern : k.includes(n.pattern);
            }).length,
          })),
        );
      case 'POST /rest/v1/rpc/mod_add_blocked_username': {
        const b = req.postDataJSON() as { pattern: string; kind: string; note: string | null };
        if (mod.names.some((n) => n.pattern === b.pattern))
          return json(route, { code: 'P0001', message: 'exists' }, 400);
        mod.names.push(b);
        mod.log.push({ action: 'block_name', who: null, detail: `${b.pattern} (${b.kind})` });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_remove_blocked_username': {
        const b = req.postDataJSON() as { pattern: string };
        mod.names = mod.names.filter((n) => n.pattern !== b.pattern);
        mod.log.push({ action: 'unblock_name', who: null, detail: b.pattern });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_log_list': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const b = req.postDataJSON() as { what: string | null; before: string | null };
        return json(
          route,
          mod.log
            .map((l, i) => ({
              id: `log-${i}`,
              action: l.action,
              detail: l.detail ?? null,
              created_at: new Date(Date.UTC(2026, 10, 10, 12, i)).toISOString(),
              moderator_name: 'Kevin',
              target_user: (l.who as string | null | undefined) ?? null,
              target_name: l.who ? String(mod.users.get(l.who as string)?.display_name ?? '') || null : null,
              target_username: l.who
                ? ((mod.users.get(l.who as string)?.username as string | undefined) ?? null)
                : null,
              report_id: (l.report as string | null | undefined) ?? null,
            }))
            .filter((l) => !b.what || l.action === b.what)
            .reverse(),
        );
      }
      case 'POST /rest/v1/rpc/mod_stats': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const { days } = req.postDataJSON() as { days: number };
        mod.statsCalls.push(days);
        return json(route, {
          days,
          reports: days === 7 ? 2 : 5,
          reports_done: days === 7 ? 1 : 3,
          by_reason: { abuse: 3, spam: 2 },
          by_kind: { post: 4, user: 1 },
          median_hours: days === 7 ? 30 : 5.5,
          actions: { ban: 1, warn: 2, resolve: 3 },
          new_users: 7,
          banned_now: 1,
          warned_now: 2,
          weeks: [
            { week: '2026-10-26', reports: 2, new_users: 3 },
            { week: '2026-11-02', reports: 2, new_users: 3 },
            { week: '2026-11-09', reports: 1, new_users: 1 },
          ],
        });
      }
      // Community-Regeln mit Versionen
      case 'POST /rest/v1/rpc/current_rules':
        return json(route, [mod.rules[mod.rules.length - 1]]);
      case 'POST /rest/v1/rpc/my_rules_consent':
        return json(route, Math.max(0, ...mod.consents));
      case 'POST /rest/v1/rpc/accept_rules': {
        const { v } = req.postDataJSON() as { v: number };
        if (!mod.rules.some((r) => r.version === v))
          return json(route, { code: 'P0001', message: 'not_found' }, 400);
        if (!mod.consents.includes(v)) mod.consents.push(v);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_rules_history':
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        return json(
          route,
          [...mod.rules].reverse().map((r) => ({
            ...r,
            publisher_name: r.version > 1 ? 'Kevin' : null,
            consents: mod.consents.filter((c) => c === r.version).length,
            accounts: 4,
          })),
        );
      case 'POST /rest/v1/rpc/mod_publish_rules': {
        if (!mod.founder) return json(route, { code: 'P0001', message: 'founder_only' }, 400);
        const b = req.postDataJSON() as { intro: string; items: string[]; summary: string };
        const version = mod.rules.length + 1;
        mod.rules.push({
          version,
          intro: b.intro,
          items: b.items,
          summary: b.summary,
          published_at: '2026-11-10T13:00:00Z',
        });
        mod.log.push({ action: 'publish_rules', who: null, detail: `Fassung ${version}: ${b.summary}` });
        return json(route, version);
      }
      // Einsprüche (ohne Anmeldung, nur mit Schlüssel)
      case 'POST /rest/v1/rpc/appeal_info': {
        const { token } = req.postDataJSON() as { token: string };
        const tok = mod.appealTokens.get(token);
        if (!tok)
          return json(route, [{ state: 'invalid', ban_until: null, ban_reason: null, appeal_status: null }]);
        const u = mod.users.get(tok.user);
        const a = mod.appeals.find((x) => x.token === token);
        return json(route, [
          {
            state: tok.used ? 'used' : u?.banned ? 'open' : 'ended',
            ban_until: u?.ban_until ?? null,
            ban_reason: u?.ban_reason ?? null,
            appeal_status: a?.status ?? null,
          },
        ]);
      }
      case 'POST /rest/v1/rpc/submit_appeal': {
        const b = req.postDataJSON() as { token: string; body: string };
        const tok = mod.appealTokens.get(b.token);
        if (!tok) return json(route, { code: 'P0001', message: 'invalid_token' }, 400);
        if (tok.used) return json(route, { code: 'P0001', message: 'already_used' }, 400);
        if (b.body.trim().length < 10) return json(route, { code: 'P0001', message: 'too_short' }, 400);
        tok.used = true;
        const u = mod.users.get(tok.user);
        mod.appeals.push({
          id: `ap-${mod.appeals.length + 1}`,
          token: b.token,
          user_id: tok.user,
          username: u?.username,
          display_name: u?.display_name,
          body: b.body,
          status: 'open',
          created_at: '2026-11-10T14:00:00Z',
          decided_at: null,
          decided_by_name: null,
          decision_note: null,
        });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/submit_feedback': {
        const b = req.postDataJSON() as Record<string, unknown>;
        const msg = String(b['message'] ?? '').trim();
        if (b['rating'] == null && !msg) return json(route, { code: 'P0001', message: 'empty' }, 400);
        if (mod.feedback.length >= 5) return json(route, { code: 'P0001', message: 'too_many' }, 400);
        mod.feedback.push({
          id: `fb-${mod.feedback.length + 1}`,
          created_at: new Date(Date.now() - mod.feedback.length * 60_000).toISOString(),
          kind: b['kind'],
          rating: b['rating'],
          areas: b['areas'],
          message: msg,
          wants_reply: b['wants_reply'],
          app_version: b['app_version'],
          platform: b['platform'],
          status: 'open',
          note: null,
          handled_at: null,
          handled_by_name: null,
          reply: null,
          replied_at: null,
          replied_by_name: null,
          user_id: 'u-kevin',
          user_name: 'Kevin',
          user_username: 'kevin',
        });
        return json(route, 'fb');
      }
      case 'POST /rest/v1/rpc/mod_feedback_list': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const { state } = req.postDataJSON() as { state: string };
        return json(
          route,
          mod.feedback.filter((f) => state === 'all' || f['status'] === state),
        );
      }
      case 'POST /rest/v1/rpc/mod_feedback_set_status': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const b = req.postDataJSON() as { item: string; new_status: string; note: string | null };
        const f = mod.feedback.find((x) => x['id'] === b.item);
        if (!f) return json(route, { code: 'P0001', message: 'not_found' }, 400);
        Object.assign(f, {
          status: b.new_status,
          note: b.note ?? f['note'],
          handled_by_name: b.new_status === 'open' ? null : 'Kevin',
          handled_at: b.new_status === 'open' ? null : '2026-11-29T12:00:00Z',
        });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_feedback_reply': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const b = req.postDataJSON() as { item: string; answer: string };
        const f = mod.feedback.find((x) => x['id'] === b.item);
        if (!f) return json(route, { code: 'P0001', message: 'not_found' }, 400);
        if (!f['wants_reply']) return json(route, { code: 'P0001', message: 'no_reply_wanted' }, 400);
        if (f['reply']) return json(route, { code: 'P0001', message: 'already_replied' }, 400);
        if (!b.answer.trim() || b.answer.length > 500) return json(route, { code: 'P0001', message: 'bad_reply' }, 400);
        Object.assign(f, {
          reply: b.answer,
          replied_at: '2026-11-30T09:00:00Z',
          replied_by_name: 'Kevin',
          status: 'done',
        });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/my_feedback': {
        return json(
          route,
          mod.feedback
            .filter((f) => f['user_id'] === 'u-kevin')
            .map((f) => ({
              id: f['id'],
              created_at: f['created_at'],
              kind: f['kind'],
              rating: f['rating'],
              message: f['message'],
              wants_reply: f['wants_reply'],
              reply: f['reply'],
              replied_at: f['replied_at'],
            })),
        );
      }
      case 'POST /rest/v1/rpc/mod_feedback_open_count': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        return json(route, mod.feedback.filter((f) => f['status'] === 'open').length);
      }
      case 'POST /rest/v1/rpc/mod_appeals': {
        if (!mod.moderator) return json(route, { code: 'P0001', message: 'not_moderator' }, 400);
        const { state } = req.postDataJSON() as { state: string };
        return json(
          route,
          mod.appeals
            .filter((a) => state === 'all' || a.status === state)
            .map((a) => {
              const u = mod.users.get(a.user_id as string);
              return {
                ...a,
                banned: u?.banned ?? false,
                ban_until: u?.ban_until ?? null,
                ban_reason: u?.ban_reason ?? null,
              };
            }),
        );
      }
      case 'POST /rest/v1/rpc/mod_decide_appeal': {
        const b = req.postDataJSON() as { appeal: string; accept: boolean; note: string | null };
        const a = mod.appeals.find((x) => x.id === b.appeal);
        if (!a) return json(route, { code: 'P0001', message: 'not_found' }, 400);
        if (a.status !== 'open') return json(route, { code: 'P0001', message: 'already_decided' }, 400);
        if (!b.accept && !b.note?.trim()) return json(route, { code: 'P0001', message: 'no_reason' }, 400);
        Object.assign(a, {
          status: b.accept ? 'accepted' : 'rejected',
          decided_at: '2026-11-10T15:00:00Z',
          decided_by_name: 'Kevin',
          decision_note: b.note,
        });
        mod.log.push({
          action: b.accept ? 'appeal_accept' : 'appeal_reject',
          who: a.user_id,
          detail: b.note,
        });
        if (b.accept) {
          const u = mod.users.get(a.user_id as string);
          if (u) Object.assign(u, { banned: false, ban_until: null, ban_reason: null });
          mod.log.push({ action: 'unban', who: a.user_id, detail: b.note });
        }
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_can_search_email':
        return json(route, mod.moderator && mod.founder);
      case 'POST /rest/v1/rpc/mod_add_warning': {
        const b = req.postDataJSON() as { who: string; reason: string; report: string | null };
        if (!b.reason.trim()) return json(route, { code: 'P0001', message: 'no_reason' }, 400);
        mod.warnings.unshift({
          id: `w-${mod.warnings.length + 1}`,
          user_id: b.who,
          reason: b.reason,
          created_at: '2026-11-10T12:00:00Z',
          expires_at: '2027-02-08T12:00:00Z',
          revoked_at: null,
          revoke_note: null,
          report_id: b.report,
          post_id: null,
          moderator_name: 'Kevin',
          active: true,
        });
        mod.log.push({ action: 'warn', who: b.who, detail: b.reason, report: b.report });
        return json(route, `w-${mod.warnings.length}`);
      }
      case 'POST /rest/v1/rpc/mod_revoke_warning': {
        const b = req.postDataJSON() as { warning: string; note: string | null };
        const w = mod.warnings.find((x) => x.id === b.warning);
        if (!w || w.revoked_at) return json(route, { code: 'P0001', message: 'not_found' }, 400);
        Object.assign(w, { revoked_at: '2026-11-10T13:00:00Z', revoke_note: b.note, active: false });
        mod.log.push({ action: 'revoke_warning', who: w.user_id, detail: b.note });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_user_warnings': {
        const { who } = req.postDataJSON() as { who: string };
        return json(
          route,
          mod.warnings.filter((w) => w.user_id === who),
        );
      }
      case 'POST /rest/v1/rpc/mod_resolve': {
        const b = req.postDataJSON() as { report: string; note: string | null };
        const r = mod.reports.find((x) => x.id === b.report);
        if (r) r.status = 'done';
        mod.log.push({ action: 'resolve', who: r?.target_user, detail: b.note });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_ban': {
        const b = req.postDataJSON() as {
          who: string;
          days: number | null;
          reason: string;
          report: string | null;
        };
        // dauerhaft nur mit frischer Passwort-Anmeldung (wie recent_password_auth(300) auf dem Server)
        if (b.days === null && Date.now() - mod.passwordAt > 300_000)
          return json(route, { code: 'P0001', message: 'reauth_required' }, 400);
        const u = mod.users.get(b.who);
        if (u) {
          u.banned = true;
          u.ban_until = b.days === null ? null : new Date(Date.now() + b.days * 86_400_000).toISOString();
          u.ban_reason = b.reason;
        }
        mod.reports.forEach((r) => r.target_user === b.who && (r.target_banned = true));
        mod.log.push({
          action: 'ban',
          who: b.who,
          detail: `${b.days ?? 'dauerhaft'}: ${b.reason}`,
          report: b.report,
        });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_unban': {
        const b = req.postDataJSON() as { who: string; note: string | null };
        const u = mod.users.get(b.who);
        if (u) {
          u.banned = false;
          u.ban_until = null;
          u.ban_reason = null;
        }
        mod.reports.forEach((r) => r.target_user === b.who && (r.target_banned = false));
        mod.log.push({ action: 'unban', who: b.who, detail: b.note });
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/toggle_save': {
        const { post } = req.postDataJSON() as { post: string };
        const i = saves.indexOf(post);
        if (i >= 0) saves.splice(i, 1);
        else saves.unshift(post);
        return json(route, i < 0);
      }
      case 'POST /rest/v1/rpc/my_saved_ids': {
        const { posts } = req.postDataJSON() as { posts: string[] };
        return json(
          route,
          posts.filter((p) => saves.includes(p)),
        );
      }
      case 'POST /rest/v1/rpc/saved_posts':
        return json(
          route,
          saves
            .map((id) => (feed as { id: string }[]).find((p) => p.id === id))
            .filter(Boolean)
            .map((p) => ({ ...p, saved_at: '2026-11-08T10:00:00Z' })),
        );
      case 'POST /rest/v1/rpc/avatar_paths': {
        const { users } = req.postDataJSON() as { users: string[] };
        return json(
          route,
          users.filter((u) => avatars.has(u)).map((u) => ({ user_id: u, avatar_path: avatars.get(u) })),
        );
      }
      case 'POST /rest/v1/rpc/set_my_avatar': {
        const { path } = req.postDataJSON() as { path: string | null };
        if (!profile) return json(route, { code: 'P0001', message: 'no_profile' }, 400);
        if (path && !storage.has(`avatars/${path}`))
          return json(route, { code: 'P0001', message: 'invalid_path' }, 400);
        const old = avatars.get(user.id) ?? null;
        if (path) avatars.set(user.id, path);
        else avatars.delete(user.id);
        return json(route, old);
      }
      case 'POST /rest/v1/rpc/mod_clear_avatar': {
        const b = req.postDataJSON() as { who: string; note: string | null };
        const old = avatars.get(b.who) ?? null;
        avatars.delete(b.who);
        mod.log.push({ action: 'delete_avatar', who: b.who, detail: b.note });
        return json(route, old);
      }
      case 'POST /rest/v1/rpc/create_group_session': {
        const body = req.postDataJSON() as { title: string | null; water_name: string | null };
        const id = `g-${group.sessions.length + 1}`;
        group.sessions.push({
          id,
          host_id: 'u-1',
          title: body.title,
          water_name: body.water_name,
          my_status: 'joined',
        });
        group.members.set(id, [
          { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'joined', is_host: true },
        ]);
        return json(route, id);
      }
      case 'POST /rest/v1/rpc/invite_to_group_session': {
        const { session, users } = req.postDataJSON() as { session: string; users: string[] };
        const list = group.members.get(session) ?? [];
        for (const u of users) {
          const f = friends.find((x) => x.user_id === u);
          if (f)
            list.push({
              user_id: u,
              username: f.username,
              display_name: f.display_name,
              status: 'invited',
              is_host: false,
            });
        }
        group.members.set(session, list);
        return json(route, users.length);
      }
      case 'POST /rest/v1/rpc/invite_to_trip2': {
        const body = req.postDataJSON() as {
          trip: string;
          users: string[];
          title: string | null;
          water_name: string | null;
          trip_date: string;
        };
        group.tripInvites.push(body);
        return json(route, body.users.length);
      }
      case 'POST /rest/v1/rpc/my_spot_links':
        return json(route, group.spotLinks);
      case 'POST /rest/v1/rpc/offer_spot_link': {
        group.spotLinkOffers.push((req.postDataJSON() as { partner: string }).partner);
        return json(route, 'offered');
      }
      case 'POST /rest/v1/rpc/respond_spot_link': {
        const body = req.postDataJSON() as { link: string; accept: boolean };
        group.spotLinkResponses.push(body);
        const row = group.spotLinks.find((r) => r.id === body.link);
        if (row) row.status = 'accepted';
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/end_spot_link': {
        const id = (req.postDataJSON() as { link: string }).link;
        group.spotLinkEnds.push(id);
        group.spotLinks = group.spotLinks.filter((r) => r.id !== id);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/join_spot_link': {
        group.spotLinkJoins.push((req.postDataJSON() as { link: string }).link);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/unshare_place': {
        group.unsharedPlaces.push((req.postDataJSON() as { place: string }).place);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/my_trip_invites':
        return json(route, group.myTripInvites);
      case 'POST /rest/v1/rpc/respond_trip_invite': {
        const body = req.postDataJSON() as { trip: string; accept: boolean };
        group.tripResponses.push(body);
        const row = group.myTripInvites.find((r) => r.trip_id === body.trip);
        if (row) row.status = body.accept ? 'accepted' : 'declined';
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/trip_invite_statuses':
        return json(route, group.tripStatuses);
      case 'POST /rest/v1/rpc/cancel_trip_invites': {
        group.tripCancels.push((req.postDataJSON() as { trip: string }).trip);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/start_trip_session': {
        const body = req.postDataJSON() as {
          title: string | null;
          water_name: string | null;
          users: string[];
        };
        const id = `g-trip-${group.tripStarts.length + 1}`;
        group.sessions.push({
          id,
          host_id: 'u-1',
          title: body.title,
          water_name: body.water_name,
          my_status: 'joined',
        });
        group.members.set(id, [
          { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'joined', is_host: true },
          ...body.users.map((u) => {
            const f = friends.find((x) => x.user_id === u);
            return {
              user_id: u,
              username: f?.username ?? u,
              display_name: f?.display_name ?? u,
              status: 'invited',
              is_host: false,
            };
          }),
        ]);
        group.tripStarts.push({ ...body, id });
        return json(route, id);
      }
      case 'POST /rest/v1/rpc/my_start_requests':
        return json(route, group.startRequests);
      case 'POST /rest/v1/rpc/signal_session': {
        const b = req.postDataJSON() as { session: string; what: string };
        group.signalSent.push(b);
        return json(route, `sig-sent-${group.signalSent.length}`);
      }
      case 'POST /rest/v1/rpc/my_session_signals':
        return json(route, group.signals);
      case 'POST /rest/v1/rpc/answer_session_signal': {
        const b = req.postDataJSON() as { signal: string; accept: boolean };
        group.signalAnswers.push(b);
        group.signals = group.signals.filter((s) => s.id !== b.signal);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/my_notifications2': {
        const body = req.postDataJSON() as { before: string | null; max_rows: number };
        const rows = group.notifications
          .filter((r) => !body.before || String(r.created_at) < body.before)
          .slice(0, body.max_rows);
        return json(route, rows);
      }
      case 'POST /rest/v1/rpc/unread_notification_count':
        return json(route, group.notifications.filter((r) => r.is_read === false).length);
      case 'POST /rest/v1/rpc/delete_notification': {
        const id = (req.postDataJSON() as { notification: string }).notification;
        group.notificationDeletes.push(id);
        group.notifications = group.notifications.filter((r) => r.id !== id);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/clear_notifications': {
        group.notificationClears += 1;
        const open = (r: Record<string, unknown>) =>
          r.invite_status === 'invited' || r.kind === 'friend_request';
        const before = group.notifications.length;
        group.notifications = group.notifications.filter(open);
        return json(route, before - group.notifications.length);
      }
      case 'POST /rest/v1/rpc/mark_notifications_read': {
        group.notificationsRead += 1;
        for (const r of group.notifications) r.is_read = true;
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/set_my_group_stats': {
        const body = req.postDataJSON() as { session: string; stats: Record<string, unknown> };
        group.statUploads.push(body);
        const rows = (group.stats.get(body.session) ?? []).filter((r) => r.user_id !== 'u-1');
        group.stats.set(body.session, [...rows, { user_id: 'u-1', ...body.stats }]);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/group_session_stats_list': {
        const { session } = req.postDataJSON() as { session: string };
        return json(route, group.stats.get(session) ?? []);
      }
      case 'POST /rest/v1/rpc/group_highlights': {
        const { session } = req.postDataJSON() as { session: string };
        return json(
          route,
          feed.filter((p) => (p as { group_session_id?: string }).group_session_id === session),
        );
      }
      case 'POST /rest/v1/rpc/my_group_sessions':
        return json(
          route,
          group.sessions.filter((g) => 'host_username' in g),
        );
      case 'POST /rest/v1/rpc/group_session_members_list': {
        const { session } = req.postDataJSON() as { session: string };
        return json(route, group.members.get(session) ?? []);
      }
      case 'POST /rest/v1/rpc/respond_group_invite': {
        const body = req.postDataJSON() as { session: string; accept: boolean };
        group.responses.push(body);
        const me = group.members.get(body.session)?.find((m) => m.user_id === 'u-1');
        if (me) me.status = body.accept ? 'joined' : 'declined';
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/leave_group_session': {
        const { session } = req.postDataJSON() as { session: string };
        group.left.push(session);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/end_group_session': {
        const { session } = req.postDataJSON() as { session: string };
        group.ended.push(session);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/mod_profile_text':
        return json(route, []);
      case 'POST /rest/v1/rpc/set_my_profile_extras':
        people.extras.push(req.postDataJSON() as Record<string, unknown>);
        return route.fulfill({ status: 204 });
      case 'POST /rest/v1/rpc/backup_put': {
        const { items } = req.postDataJSON() as { items: Record<string, unknown>[] };
        if (cloud.fail) return json(route, { code: 'P0001', message: cloud.fail }, 400);
        for (const i of items) {
          if (i['file_ref'] === 'backups' && !cloud.files.has(String(i['file_path'])))
            return json(route, { code: 'P0001', message: 'file_missing' }, 400);
          if (i['file_ref'] === 'post-photos' && !storage.has(String(i['file_path'])))
            return json(route, { code: 'P0001', message: 'file_missing' }, 400);
        }
        return json(
          route,
          items.map((i) => {
            const rev = ++cloud.rev;
            cloud.rows.set(`${String(i['kind'])}:${String(i['item_id'])}`, { ...i, rev });
            return { kind: i['kind'], item_id: i['item_id'], rev };
          }),
        );
      }
      case 'POST /rest/v1/rpc/backup_list': {
        const { since } = req.postDataJSON() as { since: number };
        return json(
          route,
          [...cloud.rows.values()]
            .filter((r) => r.rev > since)
            .map((r) => ({
              kind: r['kind'],
              item_id: r['item_id'],
              rev: r.rev,
              deleted: r['deleted'] ?? false,
              data: r['data'] ?? null,
              file_ref: r['file_ref'] ?? null,
              file_path: r['file_path'] ?? null,
              file_bytes: 0,
            })),
        );
      }
      case 'POST /rest/v1/rpc/backup_usage': {
        const live = [...cloud.rows.values()].filter((r) => !r['deleted']);
        const fileBytes = live.reduce(
          (n, r) => n + (r['file_ref'] === 'backups' ? (cloud.files.get(String(r['file_path']))?.length ?? 0) : 0),
          0,
        );
        return json(route, [
          {
            item_count: live.length,
            file_bytes: fileBytes,
            data_bytes: JSON.stringify(live.map((r) => r['data'])).length,
            limit_bytes: 524288000,
            last_rev: cloud.rev,
          },
        ]);
      }
      case 'POST /rest/v1/rpc/backup_delete_all': {
        const paths = [...cloud.rows.values()]
          .filter((r) => r['file_ref'] === 'backups')
          .map((r) => String(r['file_path']));
        cloud.rows.clear();
        return json(route, paths);
      }
      case 'POST /rest/v1/rpc/set_post_tags': {
        const b = req.postDataJSON() as { post: string; tags: { user: string; photo: number; x: number; y: number }[] };
        tagging.set.push(b);
        return json(route, null);
      }
      case 'POST /rest/v1/rpc/remove_post_tag': {
        const b = req.postDataJSON() as { post: string; who: string };
        tagging.removed.push(b);
        tagging.rows = tagging.rows.filter((r) => !(r.post_id === b.post && r.user_id === b.who));
        return json(route, null);
      }
      case 'POST /rest/v1/rpc/post_tags_for': {
        const b = req.postDataJSON() as { posts: string[] };
        return json(
          route,
          tagging.rows.filter((r) => b.posts.includes(r.post_id as string)),
        );
      }
      case 'POST /rest/v1/rpc/tagged_posts':
        return json(route, tagging.tagged);
      case 'POST /rest/v1/rpc/publish_post': {
        const b = req.postDataJSON() as {
          post_id: string;
          caption: string | null;
          vis: string;
          paths: string[];
          species: string | null;
          length: number | null;
          grp: string | null;
        };
        if (!['private', 'friends', 'public'].includes(b.vis))
          return json(route, { code: 'P0001', message: 'bad_visibility' }, 400);
        if (b.paths.some((path) => !path.startsWith(`${user.id}/${b.post_id}/`) || !storage.has(path)))
          return json(route, { code: 'P0001', message: 'photo_missing' }, 400);
        const created = !posts.has(b.post_id);
        posts.set(b.post_id, {
          id: b.post_id,
          caption: b.caption,
          visibility: b.vis,
          photo_paths: b.paths,
          species_id: b.species,
          length_cm: b.length,
          ...(b.grp ? { group_session_id: b.grp } : {}),
        } as { id: string; caption: string | null; visibility: string; photo_paths: string[] });
        return json(route, created ? 'created' : 'updated');
      }
      case 'POST /rest/v1/rpc/user_profile_v2': {
        const { name } = req.postDataJSON() as { name: string };
        const p = people.profiles.get(name);
        return json(route, p ? [p] : []);
      }
      case 'POST /rest/v1/rpc/user_posts': {
        const { author, only_ids, before } = req.postDataJSON() as {
          author: string;
          only_ids: string[] | null;
          before: string | null;
        };
        return json(
          route,
          feed.filter((p) => {
            const x = p as { author_id?: string; id?: string; created_at?: string };
            return (
              x.author_id === author &&
              (!only_ids || only_ids.includes(x.id ?? '')) &&
              (!before || Date.parse(x.created_at ?? '') < Date.parse(before))
            );
          }),
        );
      }
      case 'POST /rest/v1/rpc/set_my_achievements': {
        const { entries } = req.postDataJSON() as { entries: Record<string, string> };
        people.achUploads.push(entries);
        return json(route, Object.keys(entries).length);
      }
      case 'POST /rest/v1/rpc/my_achievements_visibility':
        return json(route, people.achVisibility);
      case 'POST /rest/v1/rpc/set_my_achievements_visibility': {
        people.achVisibility = (req.postDataJSON() as { v: string }).v;
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/user_achievements': {
        const { author } = req.postDataJSON() as { author: string };
        return json(
          route,
          people.achievements.get(author) ?? [{ visible: false, key: null, unlocked_at: null }],
        );
      }
      case 'POST /rest/v1/rpc/set_my_dex': {
        const { entries } = req.postDataJSON() as { entries: { species: string; year: number }[] };
        people.dexUploads.push(entries);
        return json(route, entries.length);
      }
      case 'POST /rest/v1/rpc/my_dex_visibility':
        return json(route, people.dexVisibility);
      case 'POST /rest/v1/rpc/set_my_dex_visibility': {
        people.dexVisibility = (req.postDataJSON() as { v: string }).v;
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/user_dex': {
        const { author } = req.postDataJSON() as { author: string };
        return json(route, people.dex.get(author) ?? [{ visible: false, species: null, first_year: null }]);
      }
      case 'POST /rest/v1/rpc/search_users_v2': {
        const { q } = req.postDataJSON() as { q: string };
        people.searches.push(q);
        return json(
          route,
          [...people.profiles.values()]
            .filter((p) => `${String(p.username)} ${String(p.display_name)}`.toLowerCase().includes(q))
            .map((p) => ({
              user_id: p.user_id,
              username: p.username,
              display_name: p.display_name,
              badges: p.badges ?? [],
              relation: p.relation,
              follows_me: p.follows_me ?? false,
            })),
        );
      }
      case 'POST /rest/v1/rpc/delete_my_account':
        profile = null;
        return route.fulfill({ status: 204 });
      case 'POST /rest/v1/rpc/suggest_anglers':
        suggest.asked += 1;
        return json(
          route,
          suggest.list.filter((r) => !suggest.dismissed.includes(String(r.user_id))),
        );
      case 'POST /rest/v1/rpc/dismiss_suggestion': {
        suggest.dismissed.push((req.postDataJSON() as { other: string }).other);
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/my_suggestion_prefs':
        return json(route, [{ ...suggest.prefs, region_on: suggest.region !== undefined }]);
      case 'POST /rest/v1/rpc/set_my_suggestion_prefs': {
        const b = req.postDataJSON() as { discoverable: boolean; waters_on: boolean };
        suggest.prefs = b;
        if (!b.waters_on) suggest.waters = [];
        return route.fulfill({ status: 204 });
      }
      case 'POST /rest/v1/rpc/set_my_region':
        suggest.region = req.postDataJSON() as { lat: number; lng: number };
        return route.fulfill({ status: 204 });
      case 'POST /rest/v1/rpc/clear_my_region':
        suggest.region = undefined;
        return route.fulfill({ status: 204 });
      case 'POST /rest/v1/rpc/set_my_waters': {
        if (!suggest.prefs.waters_on) return json(route, 0);
        suggest.waters = (req.postDataJSON() as { entries: { id: string; name: string }[] }).entries;
        suggest.waterUploads += 1;
        return json(route, suggest.waters.length);
      }
      default:
        return json(route, { message: `nicht nachgebildet: ${key}` }, 404);
    }
  });
  // nicht aufzählbar, damit `expect(calls).toEqual([...])` nur die Aufrufe vergleicht
  return Object.defineProperties(calls, {
    storage: { value: storage },
    cloud: { value: cloud },
    posts: { value: posts },
    spots: { value: spots },
    reports: { value: reports },
    blocks: { value: blocks },
    likes: { value: likes },
    comments: { value: comments },
    mod: { value: mod },
    avatars: { value: avatars },
    saves: { value: saves },
    tagging: { value: tagging },
    group: { value: group },
    people: { value: people },
    suggest: { value: suggest },
  }) as string[] & {
    suggest: typeof suggest;
    people: typeof people;
    group: typeof group;
    saves: typeof saves;
    tagging: typeof tagging;
    avatars: typeof avatars;
    mod: typeof mod;
    likes: typeof likes;
    comments: typeof comments;
    reports: typeof reports;
    blocks: typeof blocks;
    storage: typeof storage;
    cloud: typeof cloud;
    posts: typeof posts;
    spots: typeof spots;
  };
}

test('ACC-3: Konto registrieren mit Passwort und Bestätigungscode, Profil, Anzeigename ändern, abmelden, anmelden, Konto löschen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/mehr');
  await waitForApp(page);
  await expect(page.getByRole('link', { name: /^Konto/ })).toBeVisible();
  await page.getByRole('link', { name: /^Konto/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Konto' })).toBeVisible();
  expect(calls).toEqual([]); // ohne Anmeldung kein Kontakt zu Supabase
  // Anmeldemaske: E-Mail und Passwort, „Passwort vergessen?“
  await expect(page.getByLabel('Passwort', { exact: true })).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
  await expect(page.getByRole('button', { name: 'Passwort vergessen?' })).toBeVisible();

  await page.getByRole('radio', { name: 'Registrieren' }).check({ force: true });
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill('Max@Example.de');
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await expect(page.getByLabel('Passwort', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
  // Regeln der Community vor dem Registrieren (Wunsch Nutzer 2026-11-03): Ablehnen verschickt nichts
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  const rules = page.getByRole('dialog', { name: 'Regeln der Community' });
  await expect(rules.getByText('Kein Spam und keine Werbung.')).toBeVisible();
  await rules.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(page.getByText(/Es wurde keine E-Mail verschickt/)).toBeVisible();
  // gelesen wird nur die aktuelle Fassung der Regeln (Versionen seit 2026-11-10) – verschickt wird nichts
  expect(calls).toEqual(['POST /rest/v1/rpc/current_rules']);
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await rules.getByRole('button', { name: 'Akzeptieren' }).click();
  await expect(page.getByText(/E-Mail an max@example\.de geschickt/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Code aus der E-Mail' }).fill('999999');
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText(/Der Code ist falsch oder abgelaufen/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Code aus der E-Mail' }).fill('123456');
  await page.getByRole('button', { name: 'Bestätigen' }).click();

  await expect(page.getByRole('heading', { name: 'Profil anlegen' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Nutzername' }).fill('hecht');
  await expect(page.getByText('Dieser Nutzername ist vergeben oder nicht erlaubt.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Nutzername' }).fill('zander.max');
  await expect(page.getByText('Frei.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Anzeigename' }).fill('Max');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByText('@zander.max')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sicherheit' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect(
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze()
        .then((r) =>
          r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
        ),
    ).toEqual([]);
  }

  // Anmeldung bleibt nach dem Neuladen erhalten; Mehr zeigt „Angemeldet“
  await page.goto('/mehr');
  await expect(page.getByRole('link', { name: /^Konto.*Angemeldet/ })).toBeVisible();
  await page.getByRole('link', { name: /^Konto/ }).click();
  await expect(page.getByText('@zander.max')).toBeVisible();

  await page.getByRole('button', { name: 'Anzeigename ändern' }).click();
  await page.getByRole('textbox', { name: 'Anzeigename' }).fill('Max M.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Max M.')).toBeVisible();

  // abmelden und mit Passwort wieder anmelden
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page.getByText('Du bist abgemeldet.')).toBeVisible();
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill('max@example.de');
  await page.getByLabel('Passwort', { exact: true }).fill('falsches Passwort');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByText('E-Mail-Adresse oder Passwort stimmen nicht.')).toBeVisible();
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByText('@zander.max')).toBeVisible();

  // Kontodetails (Vorlage Nutzer 2026-11-11): Kopfkarte, Sicherheit als Zeilen, Follower, Löschen eingeklappt
  await expect(page.getByRole('heading', { level: 1, name: 'Kontodetails' })).toBeVisible();
  const hero = page.getByRole('region', { name: 'Kontodetails' });
  await expect(hero.getByText('max@example.de')).toBeVisible();
  await expect(hero.getByText('Aktiv')).toBeVisible();
  await expect(hero.getByRole('link', { name: 'Profil und Profilbild bearbeiten' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sicherheit' }).getByRole('button')).toHaveText([
    'Passwort ändern',
    'E-Mail-Adresse ändern',
    'Auf allen anderen Geräten abmelden',
  ]);
  await expect(page.getByRole('link', { name: /^Follower verwalten/ })).toHaveAttribute(
    'href',
    /\/profil\/freunde$/,
  );
  await expect(page.getByRole('button', { name: 'Konto endgültig löschen' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Visitenkarte ganz oben unter Mehr führt zu den Kontoeinstellungen
  await page.goto('/mehr');
  const card = page.getByRole('link', { name: /^Kontodetails: Max M\./ });
  await expect(card).toBeVisible();
  await expect(card.getByText('@zander.max')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Konto$/ })).toHaveCount(0);
  await card.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kontodetails' })).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.getByRole('button', { name: /^Konto löschen/ }).click();
  await page.getByRole('textbox', { name: /deinen Nutzernamen „zander.max“ eingeben/ }).fill('zander.max');
  await page.getByLabel('Zum Bestätigen dein Passwort eingeben').fill(PASSWORD);
  await page.getByRole('button', { name: 'Konto endgültig löschen' }).click();
  await expect(page.getByText('Dein Konto wurde gelöscht.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'E-Mail-Adresse' })).toBeVisible();
  expect(calls).toContain('POST /rest/v1/rpc/delete_my_account');
  // keine Fangdaten an Supabase (beim Löschen werden nur die eigenen Beitragsfotos aufgelistet)
  expect(
    calls.every((c) =>
      /\/(auth\/v1|storage\/v1\/object\/list\/(post-photos|avatars|backups)|rest\/v1\/(profiles|user_badges|rpc\/(username_available|delete_my_account|my_friends|my_follows|my_follow_counts|my_account_private|is_moderator|avatar_paths|user_posts|current_rules|my_rules_consent|accept_rules|my_start_requests|my_session_signals|my_trip_invites|trip_invite_statuses|unread_notification_count|my_spot_links|my_suggestion_prefs|set_my_waters)))/.test(
        c,
      ),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('fangpunkt.auth'))).toBeNull();
  // erwartet: die Antworten 403/400 auf den falschen Code und das falsche Passwort
  expect(errors.filter((e) => !/status of (403|400)/.test(e))).toEqual([]);
});

test('ACC-4: Links aus den Mails – Bestätigung meldet an, Passwort-Link fragt das neue Passwort ab, abgelaufener Link wird erklärt', async ({
  page,
}) => {
  const calls = await fakeSupabase(page);
  await page.goto(
    `/#access_token=${TOKEN}&expires_at=${EXP}&expires_in=3600&refresh_token=r-1&token_type=bearer&type=signup`,
  );
  await waitForApp(page);
  await expect(page).toHaveURL(/\/mehr\/konto#?$/);
  await expect(page.getByText('E-Mail bestätigt – willkommen bei Fangpunkt!')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Profil anlegen' })).toBeVisible();
  expect(calls).toContain('GET /auth/v1/user');
  expect(await page.evaluate(() => location.hash)).toBe('');

  // „Passwort vergessen?“ per Link
  await page.evaluate(() => localStorage.removeItem('fangpunkt.auth'));
  await page.goto(
    `/#access_token=${TOKEN}&expires_at=${EXP}&expires_in=3600&refresh_token=r-1&token_type=bearer&type=recovery`,
  );
  await waitForApp(page);
  await expect(page.getByRole('heading', { name: 'Neues Passwort festlegen' })).toBeVisible();
  await page.getByLabel('Neues Passwort').fill('Barsch im Nebel 42');
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByRole('heading', { name: 'Profil anlegen' })).toBeVisible();
  expect(calls).toContain('PUT /auth/v1/user');

  await page.evaluate(() => localStorage.removeItem('fangpunkt.auth'));
  await page.goto(
    '/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  );
  await waitForApp(page);
  await expect(page).toHaveURL(/\/mehr\/konto$/);
  await expect(page.getByText(/Der Link ist abgelaufen/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'E-Mail-Adresse' })).toBeVisible();
});

test('ACC-6: Passwort vergessen per Code, danach anmelden; Sicherheit: Passwort ändern, E-Mail ändern, andere Geräte abmelden', async ({
  page,
}) => {
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();

  await page.getByRole('button', { name: 'Passwort vergessen?' }).click();
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill('max@example.de');
  await page.getByRole('button', { name: 'Link senden' }).click();
  await expect(page.getByText(/Falls es ein Konto mit max@example\.de gibt/)).toBeVisible();
  expect(calls).toContain('POST /auth/v1/recover');
  await page.getByRole('textbox', { name: 'Code aus der E-Mail' }).fill('123456');
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByRole('heading', { name: 'Neues Passwort festlegen' })).toBeVisible();
  await page.getByLabel('Neues Passwort').fill('Barsch im Nebel 42');
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByText('@kevin')).toBeVisible();

  await page.getByRole('button', { name: 'Passwort ändern' }).click();
  await page.getByLabel('Aktuelles Passwort').fill('Barsch im Nebel 42');
  await page.getByLabel('Neues Passwort').fill(PASSWORD);
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByText(/Passwort gespeichert/)).toBeVisible();
  // nach dem Ändern: andere Geräte abgemeldet
  expect(calls.filter((c) => c === 'POST /auth/v1/logout').length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'E-Mail-Adresse ändern' }).click();
  await page.getByRole('textbox', { name: 'Neue E-Mail-Adresse' }).fill('neu@example.de');
  await page.getByLabel('Aktuelles Passwort').fill(PASSWORD);
  await page.getByRole('button', { name: 'E-Mail-Adresse ändern' }).click();
  await expect(page.getByText(/an deine bisherige und an neu@example\.de/)).toBeVisible();

  await page.getByRole('button', { name: 'Auf allen anderen Geräten abmelden' }).click();
  await expect(page.getByText('Auf allen anderen Geräten abgemeldet.')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect(
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze()
        .then((r) =>
          r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
        ),
    ).toEqual([]);
  }
});

test('ACC-5: Konto freigeschaltet – Mehr → Konto zeigt das Anmeldeformular, ohne vorher Supabase zu fragen', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route('https://sgnyymciwnwjgvojptwu.supabase.co/**', (route) => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.goto('/mehr');
  await waitForApp(page);
  await expect(page.getByRole('link', { name: /^Konto/ })).toBeVisible();
  await page.getByRole('link', { name: /^Konto/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Konto' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'E-Mail-Adresse' })).toBeVisible();
  await expect(page.getByText(/Demnächst/)).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Ohne Eingabe keine Anfrage an Supabase
  expect(calls).toEqual([]);
});

const PASSWORD = 'Zander am Abend 7';

/** Registrieren mit Passwort und Code aus der Bestätigungsmail (Regeln einmal akzeptieren) */
async function signUp(page: Page, email = 'max@example.de') {
  await page.goto('/mehr/konto');
  await waitForApp(page);
  await page.getByRole('radio', { name: 'Registrieren' }).check({ force: true });
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(email);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Konto erstellen' }).click();
  await page
    .getByRole('dialog', { name: 'Regeln der Community' })
    .getByRole('button', { name: 'Akzeptieren' })
    .click();
  await page.getByRole('textbox', { name: 'Code aus der E-Mail' }).fill('123456');
  await page.getByRole('button', { name: 'Bestätigen' }).click();
}

/** Registrieren und Profil anlegen (gemeinsam für viele Tests) */
async function signInWithProfile(page: Page, username: string) {
  await signUp(page);
  await page.getByRole('textbox', { name: 'Nutzername' }).fill(username);
  await expect(page.getByText('Frei.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Anzeigename' }).fill('Kevin');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByText(`@${username}`)).toBeVisible();
}

async function jpeg(page: Page) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('kein Canvas');
    ctx.fillStyle = '#2d9cdb';
    ctx.fillRect(0, 0, 800, 600);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()));
  });
  return { name: 'fang.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) };
}

const founderBadge = (page: Page | Locator) => page.getByRole('img', { name: /Abzeichen: Founder/ });

test('BADGE-3: FOUNDER vom Server – im Konto, auf dem Profil (groß), am Beitrag und am Kommentar (klein)', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fakeSupabase(page, ['founder']);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await expect(founderBadge(page)).toBeVisible();
  await expect(page.getByText('FOUNDER')).toBeVisible();

  await page.goto('/profil');
  await waitForApp(page);
  await expect(founderBadge(page)).toBeVisible();
  await expect(page.getByText('FOUNDER')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await expect(founderBadge(page).first()).toBeVisible();

  await page.getByRole('button', { name: 'Kommentieren' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kommentare' });
  await sheet.getByLabel('Kommentar hinzufügen').fill('Petri Heil!');
  await sheet.getByLabel('Kommentar hinzufügen').press('Enter');
  await expect(sheet.getByText('Petri Heil!')).toBeVisible();
  await expect(founderBadge(sheet)).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('BADGE-4: normales Konto ohne Abzeichen – auch ein manipulierter Speicher ändert das nicht', async ({
  page,
}) => {
  await fakeSupabase(page, []);
  await signInWithProfile(page, 'max');
  await expect(founderBadge(page)).toHaveCount(0);

  // Abzeichen im Gerätespeicher selbst eintragen: der Server sagt beim nächsten Start „keins“
  await page.evaluate(() =>
    localStorage.setItem(
      'fangpunkt.badges',
      JSON.stringify({ userId: 'u-1', badges: ['founder'], checkedAt: 1 }),
    ),
  );
  await page.goto('/profil');
  await waitForApp(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  await expect(founderBadge(page)).toHaveCount(0);
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem('fangpunkt.badges'))) ?? '{}'),
  ).toMatchObject({
    userId: 'u-1',
    badges: [],
  });

  // abmelden: gemerkte Abzeichen werden vergessen
  await page.goto('/mehr/konto');
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page.getByText('Du bist abgemeldet.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('fangpunkt.badges'))).toBeNull();
});

test('FRD-2: Follower – Reiter, Suche, Anfrage bestätigen, folgen, zurückziehen, Follower entfernen; Zahlen im Profil', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const server = await fakeSupabase(
    page,
    [],
    [
      {
        request_id: 'r-anna',
        user_id: 'u-anna',
        username: 'anna',
        display_name: 'Anna',
        status: 'pending',
        direction: 'incoming',
        badges: ['founder'],
        since: '2026-11-04T09:00:00Z',
      },
    ],
  );
  // Annas Konto ist öffentlich: Zurückfolgen gilt sofort; Zander ist privat (Standard)
  server.people.profiles.set('anna', {
    user_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna',
    is_private: false,
  });
  server.people.profiles.set('zander', {
    user_id: 'u-zander',
    username: 'zander',
    display_name: 'Zander Tom',
    badges: [],
    relation: 'none',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil');
  await waitForApp(page);
  // kein Hinweistext zu offenen Anfragen im Profil (Wunsch Nutzer 2026-11-24)
  await expect(page.getByText(/Folge-Anfrage/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Leute finden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Follower' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Follower und Gefolgt' });
  await expect(tabs.getByRole('link', { name: 'Follower (0)' })).toHaveAttribute('aria-current', 'page');
  await expect(tabs.getByRole('link', { name: 'Gefolgt (0)' })).not.toHaveAttribute('aria-current', 'page');

  const requests = page.getByRole('region', { name: 'Anfragen (1)' });
  await expect(requests.getByText('Anna', { exact: true })).toBeVisible();
  await expect(requests.getByRole('img', { name: /Abzeichen: Founder/ })).toBeVisible();
  // der gefüllte Knopf hat sichtbare Schrift (nicht in der Farbe seines Hintergrunds)
  const confirm = requests.getByRole('button', { name: 'Bestätigen' });
  const colors = await confirm.evaluate((el) => {
    const c = getComputedStyle(el);
    return { text: c.color, bg: c.backgroundColor };
  });
  expect(colors.text).not.toBe(colors.bg);
  await confirm.click();
  await expect(page.getByText('@anna folgt dir jetzt.')).toBeVisible();
  const followers = page.getByRole('list', { name: 'Follower (1)' });
  await expect(followers.getByText('@anna')).toBeVisible();
  await expect(followers.getByRole('button', { name: 'Zurück folgen' })).toBeVisible();

  // Suche: filtert die Liste; ab 3 Zeichen kommen weitere Nutzer vom Server dazu
  const search = page.getByRole('searchbox', { name: 'Nutzer suchen' });
  await search.fill('ann');
  await expect(followers.getByText('@anna')).toBeVisible();
  await search.fill('xyz');
  await expect(page.getByText('Niemand gefunden.')).toBeVisible();
  await search.fill('zander');
  const hits = page.getByRole('list', { name: 'Treffer' });
  await hits.getByRole('button', { name: 'Folgen', exact: true }).click();
  await expect(page.getByText('Anfrage an @zander gesendet – @zander muss sie bestätigen.')).toBeVisible();
  await search.fill('');
  await tabs.getByRole('link', { name: 'Gefolgt (0)' }).click();
  await expect(page).toHaveURL(/#gefolgt$/);
  await expect(tabs.getByRole('link', { name: 'Gefolgt (0)' })).toHaveAttribute('aria-current', 'page');
  const requested = page.getByRole('region', { name: 'Von dir angefragt' });
  await expect(requested.getByText('@zander')).toBeVisible();
  // der Schalter „Privates Konto“ liegt nur noch unter Konto → Privatsphäre
  await expect(page.getByRole('checkbox', { name: 'Privates Konto' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await requested.getByRole('button', { name: 'Zurückziehen' }).click();
  await expect(page.getByRole('region', { name: 'Von dir angefragt' })).toHaveCount(0);

  // zurück folgen → Freunde (folgen sich gegenseitig)
  await tabs.getByRole('link', { name: 'Follower (1)' }).click();
  await followers.getByRole('button', { name: 'Zurück folgen' }).click();
  await expect(tabs.getByRole('link', { name: 'Gefolgt (1)' })).toBeVisible();
  await expect(followers.getByText('@anna · Freund')).toBeVisible();
  await tabs.getByRole('link', { name: 'Gefolgt (1)' }).click();
  await expect(page.getByRole('list', { name: 'Gefolgt (1)' }).getByText('@anna · Freund')).toBeVisible();

  await page.goto('/profil');
  const counts = page.getByRole('region', { name: 'Profil' });
  await expect(counts.getByRole('link', { name: /^1\s*Follower$/ })).toBeVisible();
  await expect(counts.getByRole('link', { name: /^1\s*Gefolgt$/ })).toBeVisible();
  await counts.getByRole('link', { name: /Follower$/ }).click();
  await expect(page).toHaveURL(/\/profil\/freunde#follower$/);
  // Follower entfernen: erst nachfragen
  await page.getByRole('list', { name: 'Follower (1)' }).getByRole('button', { name: 'Entfernen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Follower entfernen?' });
  await expect(sheet.getByText('Anna als Follower entfernen?')).toBeVisible();
  await sheet.getByRole('button', { name: 'Ja, entfernen' }).click();
  await expect(tabs.getByRole('link', { name: 'Follower (0)' })).toBeVisible();
  await expect(page.getByText('Noch keine Follower.', { exact: false })).toBeVisible();
  // erwartet: keine Fehler (kein unbekannter Nutzername mehr, die Suche meldet „Niemand gefunden“)
  expect(errors).toEqual([]);
});

test('FRD-4: Privates Konto ausschalten bestätigt offene Anfragen', async ({ page }) => {
  await fakeSupabase(
    page,
    [],
    [
      {
        request_id: 'r-bert',
        user_id: 'u-bert',
        username: 'bert',
        display_name: 'Bert',
        status: 'pending',
        direction: 'incoming',
        badges: [],
        since: '2026-11-04T09:00:00Z',
      },
    ],
  );
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/freunde');
  await waitForApp(page);
  await expect(page.getByRole('region', { name: 'Anfragen (1)' })).toBeVisible();
  // ausgeschaltet wird es unter Konto → Privatsphäre
  await page.goto('/mehr/konto/privatsphaere');
  await waitForApp(page);
  const box = page.getByRole('checkbox', { name: 'Privates Konto' });
  await box.click();
  await expect(box).not.toBeChecked();
  await page.goto('/profil/freunde');
  await waitForApp(page);
  await expect(page.getByRole('list', { name: 'Follower (1)' }).getByText('@bert')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Anfragen/ })).toHaveCount(0);
});

test('FRD-3: Freunde ohne Anmeldung – Hinweis aufs Konto, keine Anfrage an Supabase', async ({ page }) => {
  const calls = await fakeSupabase(page);
  await page.goto('/profil/freunde');
  await waitForApp(page);
  await expect(page.getByText(/Zum Folgen brauchst du ein Konto/)).toBeVisible();
  await page.getByRole('link', { name: 'Zum Konto' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Konto' })).toBeVisible();
  expect(calls).toEqual([]);
});

test('PST-3: Beitrag sichern – angemeldet geht er mit Foto und Vorschaubild auf den Server, Änderungen folgen, „Nur ich“ bleibt auf dem Server', async ({
  page,
}) => {
  const server = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  await page.goto('/profil/neu');
  await waitForApp(page);
  await expect(page.getByRole('button', { name: /^Sichtbar für/ })).toBeVisible();
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await page.getByLabel('Text').fill('Hecht vom Steg');
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  // der Abgleich läuft im Hintergrund (PostSync): auf den Server-Stand warten statt sofort zu prüfen
  await expect
    .poll(() => [...server.posts.values()])
    .toEqual([expect.objectContaining({ caption: 'Hecht vom Steg', visibility: 'friends' })]);
  expect([...server.storage.keys()].sort()).toEqual([
    expect.stringMatching(/^u-1\/[0-9a-f-]+\/1\.jpg$/),
    expect.stringMatching(/^u-1\/[0-9a-f-]+\/1\.thumb\.jpg$/),
  ]);
  // nie über die Tabelle (Upsert ohne Spaltenrechte), immer über publish_post
  expect([...server]).not.toContain('POST /rest/v1/posts');
  await openPostMenu(page);
  await expect(page.getByRole('status').filter({ hasText: 'Auf dem Server gesichert' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nicht mehr teilen' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Text').fill('Hecht vom Steg, 92 cm');
  // das Formular ist länger geworden (Fischart/Länge): erst hinscrollen, sonst liegt die Leiste darüber
  await page.getByRole('radio', { name: 'Alle' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.getByRole('radio', { name: 'Alle' }).check({ force: true });
  await expect(page.getByText(/auch für Fremde unter Feed → Entdecken/)).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => [...server.posts.values()][0]?.caption).toBe('Hecht vom Steg, 92 cm');
  expect([...server.posts.values()][0]?.visibility).toBe('public');

  await openPostMenu(page);
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByRole('radio', { name: 'Nur ich' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.getByRole('radio', { name: 'Nur ich' }).check({ force: true });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => [...server.posts.values()][0]?.visibility).toBe('private');
  expect(server.posts.size).toBe(1);
  expect(server.storage.size).toBe(2);
});

test('PST-4: ohne Anmeldung bleibt ein neuer Beitrag auf dem Gerät', async ({ page }) => {
  const server = await fakeSupabase(page);
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await openPostMenu(page);
  await expect(page.getByRole('status').filter({ hasText: 'Nur auf diesem Gerät' })).toBeVisible();
  expect(server).toEqual([]);
});

test('PST-5: vor der Anmeldung gepostete Beiträge werden nach der Anmeldung automatisch gesichert, Stand unter Einstellungen', async ({
  page,
}) => {
  const server = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await page.getByLabel('Text').fill('Barsch am Morgen');
  await page.getByRole('button', { name: /^Sichtbar für/ }).click();
  await page.getByRole('dialog', { name: 'Sichtbar für' }).getByRole('radio', { name: 'Alle' }).check({ force: true });
  await page.getByRole('dialog', { name: 'Sichtbar für' }).getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Posten' }).click();
  await expect(page.getByRole('list', { name: 'Beiträge' }).getByRole('link')).toHaveCount(1);
  expect(server.posts.size).toBe(0);

  await signInWithProfile(page, 'kevin');
  // ohne Zutun hochgeladen, Sichtbarkeit bleibt
  await expect
    .poll(() => [...server.posts.values()])
    .toEqual([expect.objectContaining({ caption: 'Barsch am Morgen', visibility: 'public' })]);
  await page.goto('/mehr/einstellungen');
  await waitForApp(page);
  await expect(page.getByText('1 Beitrag gesichert.')).toBeVisible();
  await page.goto('/profil');
  await waitForApp(page);
  await expect(page.getByText(/von \d+ Beiträgen gesichert/)).toHaveCount(0);
});

test('PST-6: weiteres Gerät – eigene Beiträge vom Server erscheinen im Profil, ohne Doppelte', async ({
  page,
}) => {
  const own = (n: number, vis: string) =>
    feedRow({
      id: `3333333${n}-3333-4333-8333-333333333333`,
      author_id: 'u-1',
      username: 'kevin',
      display_name: 'Kevin',
      caption: `Vom Handy ${n}`,
      visibility: vis,
      photo_paths: [`u-1/3333333${n}-3333-4333-8333-333333333333/1.jpg`],
      created_at: `2026-11-0${n}T08:00:00+00:00`,
    });
  const server = await fakeSupabase(page, [], [], [own(1, 'private'), own(2, 'friends')]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil');
  await waitForApp(page);
  await expect(page.getByRole('list', { name: 'Beiträge' }).getByRole('link')).toHaveCount(2);
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await expect(page.getByText('Vom Handy 2').first()).toBeVisible();
  await openPostMenu(page);
  await expect(page.getByRole('status').filter({ hasText: 'Auf dem Server gesichert' })).toBeVisible();
  // nichts wird zurückgeschickt
  expect(server.filter((c) => c.includes('publish_post'))).toEqual([]);
  await page.reload();
  await waitForApp(page);
  await page.goto('/profil');
  await expect(page.getByRole('list', { name: 'Beiträge' }).getByRole('link')).toHaveCount(2);
});

/** Optionen eines eigenen Beitrags (Detailansicht, „⋯“ rechts neben dem Namen) */
const openPostMenu = async (page: Page) => {
  await page.getByRole('button', { name: 'Optionen für den Beitrag' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Optionen für den Beitrag' })).toBeVisible();
};
const closePostMenu = (page: Page) => page.keyboard.press('Escape');

const feedRow = (o: Record<string, unknown>) => ({
  id: '11111111-1111-4111-8111-111111111111',
  author_id: 'u-anna',
  username: 'anna',
  display_name: 'Anna',
  badges: [],
  caption: 'Zander am Abend',
  visibility: 'friends',
  photo_paths: ['u-anna/p1/1.jpg', 'u-anna/p1/2.jpg'],
  created_at: '2026-11-06T18:00:00+00:00',
  ...o,
});

test('FEED-2: Feed in der Leiste – Beiträge von Freunden mit Fotos, Name, Abzeichen und Text', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fakeSupabase(
    page,
    [],
    [],
    [
      feedRow({}),
      feedRow({
        id: '22222222-2222-4222-8222-222222222222',
        author_id: 'u-1',
        username: 'kevin',
        display_name: 'Kevin',
        badges: ['founder'],
        caption: null,
        photo_paths: ['u-1/p2/1.jpg'],
        created_at: '2026-11-05T08:00:00+00:00',
      }),
    ],
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(nav.getByRole('link')).toHaveText(['Karte', 'Fangbuch', 'Feed', 'Profil', 'Wetter', 'Mehr']);
  await nav.getByRole('link', { name: 'Feed' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible();

  const anna = page.getByRole('article', { name: /^Beitrag von Anna/ });
  await expect(anna.getByText('Zander am Abend')).toBeVisible();
  await expect(anna.getByRole('list', { name: 'Fotos von Anna' }).getByRole('listitem')).toHaveCount(2);
  await expect(anna.locator('img').first()).toHaveJSProperty('naturalWidth', 1);
  const own = page.getByRole('article', { name: /^Beitrag von Kevin/ });
  await expect(own.getByRole('img', { name: /Abzeichen: Founder/ })).toBeVisible();
  await expect(page.getByText('Das waren alle Beiträge.')).toBeVisible();
  // alle Beiträge gleich groß (4:5), egal wie das Foto ist; senkrechtes Wischen bleibt beim Seiten-Scrollen
  // (Fehler Nutzer 2026-11-10: beim Scrollen verschoben sich die Fotos mit)
  for (const card of [anna, own]) {
    const photos = card.getByRole('list', { name: /^Fotos von/ });
    const box = await photos.boundingBox();
    expect(box && Math.abs(box.height / box.width - 1.25)).toBeLessThan(0.02);
    expect(await photos.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y pinch-zoom');
  }
  // Profilbild ist rund und füllt den Kreis; es führt wie der Name zum Profil
  await expect(anna.locator('a[href$="/profil/nutzer/anna"]')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('FEED-6: Feed nach unten ziehen aktualisiert mit Ladeanimation, kein Aktualisieren-Knopf mehr', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [], [feedRow({})]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  await expect(page.getByText('Zander am Abend')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aktualisieren' })).toHaveCount(0);
  const feedCalls = () => calls.filter((c) => /rpc\/feed$/.test(c)).length;
  const before = feedCalls();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: 195, y }],
    });
  // kurzer Zug: keine Aktualisierung
  await touch('touchStart', 200);
  for (const y of [210, 220, 228]) await touch('touchMove', y);
  await touch('touchEnd', 228);
  await page.waitForTimeout(400);
  expect(feedCalls()).toBe(before);
  // langer Zug: Animation, dann neu laden
  await touch('touchStart', 200);
  for (const y of [230, 270, 320, 380, 440]) await touch('touchMove', y);
  await expect(page.getByRole('status').filter({ hasText: 'Wird aktualisiert' })).toHaveCount(0);
  await touch('touchEnd', 440);
  await expect(page.getByText('Wird aktualisiert …')).toBeAttached();
  await expect.poll(feedCalls).toBe(before + 1);
  await expect(page.getByText('Wird aktualisiert …')).toHaveCount(0);
  await expect(page.getByText('Zander am Abend')).toBeVisible();
  expect(errors).toEqual([]);
});

test('FEED-3: leerer Feed führt zu „Leute finden“; ohne Anmeldung Hinweis und keine Anfrage', async ({
  page,
}) => {
  const calls = await fakeSupabase(page);
  await page.goto('/feed');
  await waitForApp(page);
  await expect(page.getByText(/Dafür brauchst du ein Konto/)).toBeVisible();
  expect(calls).toEqual([]);

  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await expect(page.getByText('Noch keine Beiträge')).toBeVisible();
  await page.getByRole('link', { name: 'Leute finden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Follower' })).toBeVisible();
});

const ANNA: FakeFriend = {
  request_id: 'r-anna',
  user_id: 'u-anna',
  username: 'anna',
  display_name: 'Anna',
  status: 'accepted',
  direction: 'incoming',
  badges: ['founder'],
  since: '2026-11-04T09:00:00Z',
};
const BUHNE = {
  id: 's-anna-1',
  place_id: 'anna-place-1',
  direction: 'incoming',
  owner_id: 'u-anna',
  owner_username: 'anna',
  owner_display_name: 'Anna',
  owner_badges: ['founder'],
  recipient_id: null,
  recipient_username: null,
  recipient_display_name: null,
  place_type: 'spot',
  name: 'Buhne 3',
  note: 'Zander abends',
  lat: 51.3283,
  lng: 6.2448,
  updated_at: '2026-11-07T08:00:00Z',
};

/** Karte ohne Fremdabrufe: Teststil statt OpenFreeMap, keine Gewässerdaten (Tipp ins Leere legt einen Ort an) */
async function localMap(page: Page) {
  await serveWaterFixture(page, { missing: true });
  await page.route('https://tiles.openfreemap.org/**', (r) =>
    r.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe8e8' } }],
      },
    }),
  );
  await page.addInitScript(() => {
    localStorage.setItem('fangpunkt.mapView', JSON.stringify({ lng: 6.2418, lat: 51.3263, zoom: 15 }));
  });
}

const LINK_ANNA = {
  id: 'l-anna',
  partner_id: 'u-anna',
  partner_username: 'anna',
  partner_display_name: 'Anna',
  partner_badges: ['founder'],
  direction: 'incoming',
  status: 'accepted',
  created_at: '2026-11-12T08:00:00Z',
  spots_from_partner: 1,
  spots_to_partner: 0,
  i_share: true,
};

test('SPOT-3: Spots teilen – Spot von Anna übernehmen, neuer Ort geht automatisch an Anna, Schalter je Ort', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [], [{ ...BUHNE }]);
  calls.group.spotLinks.push({ ...LINK_ANNA });
  await localMap(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/');
  await waitForApp(page);
  await page.waitForFunction(() => !!window.__fangpunktMap?.getLayer('fp-places'), null, { timeout: 30_000 });

  // Kartenfilter: Spots von Freunden lassen sich aus- und wieder einblenden
  const sharedCount = () =>
    page.evaluate(() => {
      const src = window.__fangpunktMap?.getSource('fp-places') as
        { serialize?: () => { data?: unknown } } | undefined;
      const fc = src?.serialize?.().data as { features?: { properties?: { entity?: string } }[] } | undefined;
      return (fc?.features ?? []).filter((f) => f.properties?.entity === 'shared').length;
    });
  await expect.poll(sharedCount).toBe(1);
  await page.getByRole('button', { name: 'Ebenen & Legende' }).click();
  const layers = page.getByRole('dialog', { name: 'Ebenen & Legende' });
  await layers.getByRole('checkbox', { name: /^Spots von Freunden/ }).uncheck();
  await expect.poll(sharedCount).toBe(0);
  await layers.getByRole('checkbox', { name: /^Spots von Freunden/ }).check();
  await expect.poll(sharedCount).toBe(1);
  await page.keyboard.press('Escape');

  // Spot von Anna: violetter Pin (Spitze unten → etwas oberhalb tippen)
  await tapRendered(page, 'fp-places', 6.2448, 51.3283, -14);
  const shared = page.getByRole('dialog', { name: 'Geteilter Spot' });
  await expect(shared.getByText('Buhne 3')).toBeVisible();
  await expect(shared.getByText(/von Anna/)).toBeVisible();
  await expect(shared.getByRole('img', { name: /Abzeichen: Founder/ })).toBeVisible();
  await expect(shared.getByText('Zander abends')).toBeVisible();
  await shared.getByRole('button', { name: 'In meine Orte übernehmen' }).click();
  await expect(page.getByText('Zu deinen Orten hinzugefügt.')).toBeVisible();
  const adopted = page.getByRole('dialog', { name: 'Angelstelle' });
  await expect(adopted.getByText('Geteilt von Anna (@anna)', { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');

  // neuer Ort: „Mit Freunden geteilt“ ist an und der Ort geht von selbst an Anna
  const p = await screenPoint(page, 6.2418, 51.3253);
  await page.mouse.click(p.x, p.y);
  await page
    .getByRole('dialog', { name: 'Neu an dieser Stelle' })
    .getByRole('button', { name: 'Angelsteg' })
    .click();
  const form = page.getByRole('dialog', { name: 'Angelsteg anlegen' });
  await form.getByLabel('Bezeichnung (optional)').fill('Steg am Schilf');
  await expect(form.getByRole('switch', { name: 'Mit Freunden geteilt' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => calls.spots.filter((x) => x.direction === 'outgoing').length).toBe(1);
  const out = calls.spots.filter((x) => x.direction === 'outgoing');
  const local = await page.evaluate(
    () =>
      new Promise<{ id: string; lat: number; lng: number }>((resolve, reject) => {
        const open = indexedDB.open('fangpunkt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('places').objectStore('places').getAll();
          req.onsuccess = () => {
            const rows = req.result as {
              id: string;
              name?: string;
              position: { lat: number; lng: number };
            }[];
            const hit = rows.find((x) => x.name === 'Steg am Schilf');
            if (hit) resolve({ id: hit.id, ...hit.position });
            else reject(new Error('Ort fehlt'));
          };
        };
      }),
  );
  // genau die gespeicherte Position, nur Art/Name/Position
  expect(out[0]).toMatchObject({
    place_type: 'jetty',
    name: 'Steg am Schilf',
    note: null,
    lat: local.lat,
    lng: local.lng,
    recipient_id: 'u-anna',
  });

  // Schalter am Ort aus: der Ort wird bei Anna entfernt
  await tapRendered(page, 'fp-places', 6.2418, 51.3253);
  const detail = page.getByRole('dialog', { name: 'Angelsteg' });
  await detail.getByRole('switch', { name: 'Mit Freunden geteilt' }).click();
  await expect.poll(() => calls.group.unsharedPlaces).toEqual([local.id]);
  await page.keyboard.press('Escape');

  // Übersicht im Profil: Karte von Anna mit Zahl der Spots
  await page.goto('/profil');
  await page.getByRole('button', { name: 'Geteilte Spots' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Geteilte Spots' })).toBeVisible();
  const incoming = page.getByRole('tabpanel');
  const card = incoming.getByRole('region', { name: 'Anna' });
  await expect(card.getByText('1 Spot mit dir geteilt')).toBeVisible();
  await card.getByRole('button', { name: 'Spots ansehen (1)' }).click();
  await expect(incoming.getByText('Buhne 3')).toBeVisible();
  await expect(incoming.getByRole('button', { name: 'In deinen Orten' })).toBeDisabled();
  await page.getByRole('tab', { name: /Von dir geteilt/ }).click();
  await expect(page.getByRole('tabpanel').getByRole('region', { name: 'Anna' })).toBeVisible();
  await page.getByRole('tab', { name: /Mit dir geteilt/ }).click();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await incoming.getByRole('button', { name: 'Auf der Karte' }).click();
  await expect(page.getByRole('dialog', { name: 'Geteilter Spot' }).getByText('Buhne 3')).toBeVisible();
  expect(errors.filter((e) => !/status of 404/.test(e))).toEqual([]);
});

test('SPOT-4: ohne Anmeldung – Hinweis aufs Konto, keine Anfrage an Supabase', async ({ page }) => {
  const calls = await fakeSupabase(page);
  await localMap(page);
  await page.goto('/profil/spots');
  await waitForApp(page);
  await expect(page.getByText(/Zum Teilen von Spots brauchst du ein Konto/)).toBeVisible();
  await page.goto('/');
  await waitForApp(page);
  await page.waitForFunction(() => !!window.__fangpunktMap?.getLayer('fp-places'), null, { timeout: 30_000 });
  expect(calls).toEqual([]);
});

test('SPOT-6: Angebot annehmen, ablehnen, anbieten und per X oder Wisch beenden (mit Rückfrage)', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.group.spotLinks.push({
    ...LINK_ANNA,
    status: 'pending',
    spots_from_partner: 0,
    spots_to_partner: 0,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/spots');
  await waitForApp(page);
  const panel = page.getByRole('tabpanel');
  const card = panel.getByRole('region', { name: 'Anna' });
  await expect(card.getByText('Möchte Spots mit dir teilen')).toBeVisible();
  await expect(card.getByRole('button', { name: /Teilen mit Anna beenden/ })).toHaveCount(0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await expect(card.getByRole('button', { name: 'Ablehnen' })).toBeVisible();
  await card.getByRole('button', { name: 'Annehmen' }).click();
  expect(calls.group.spotLinkResponses).toEqual([{ link: 'l-anna', accept: true }]);
  // nach dem Annehmen: keine Antwortknöpfe mehr, dafür die Zahl und das X
  await expect(card.getByRole('button', { name: 'Annehmen' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Ablehnen' })).toHaveCount(0);
  await expect(card.getByText('0 Spots mit dir geteilt')).toBeVisible();

  // X fragt nach; Abbrechen lässt alles, wie es ist
  await card.getByRole('button', { name: 'Teilen mit Anna beenden' }).click();
  const confirm = page.getByRole('dialog', { name: 'Teilen beenden?' });
  await expect(confirm.getByText(/Alle Spots, die Anna mit dir geteilt hat, verschwinden/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Abbrechen' }).click();
  expect(calls.group.spotLinkEnds).toEqual([]);

  // Wisch von rechts nach links fragt genauso nach
  const box = await card.boundingBox();
  if (!box) throw new Error('Karte fehlt');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 20, y);
  await page.dispatchEvent('[aria-label="Anna"]', 'pointerdown', {
    pointerType: 'touch',
    pointerId: 7,
    clientX: box.x + box.width - 20,
    clientY: y,
    isPrimary: true,
  });
  await page.dispatchEvent('[aria-label="Anna"]', 'pointermove', {
    pointerType: 'touch',
    pointerId: 7,
    clientX: box.x + 10,
    clientY: y,
    isPrimary: true,
  });
  await page.dispatchEvent('[aria-label="Anna"]', 'pointerup', {
    pointerType: 'touch',
    pointerId: 7,
    clientX: box.x + 10,
    clientY: y,
    isPrimary: true,
  });
  await expect(confirm).toBeVisible();
  expect(calls.group.spotLinkEnds).toEqual([]);
  await confirm.getByRole('button', { name: 'Teilen beenden' }).click();
  await expect.poll(() => calls.group.spotLinkEnds).toEqual(['l-anna']);
  await expect(panel.getByRole('region', { name: 'Anna' })).toHaveCount(0);
  await expect(page.getByText('Teilen beendet.')).toBeVisible();

  // Anbieten an einen Freund ohne Verbindung
  await panel.getByRole('button', { name: 'Spot teilen' }).click();
  const offer = page.getByRole('dialog', { name: 'Spots teilen mit …' });
  await offer.getByRole('button', { name: 'Anbieten' }).click();
  await expect.poll(() => calls.group.spotLinkOffers).toEqual(['u-anna']);
  await expect(page.getByText('Angebot gesendet.')).toBeVisible();
  expect(errors).toEqual([]);
});

const FEED_ANNA = {
  id: 'post-anna-1',
  author_id: 'u-anna',
  username: 'anna',
  display_name: 'Anna',
  badges: [],
  caption: 'Zander am Abend',
  visibility: 'friends',
  photo_paths: ['u-anna/post-anna-1/1.jpg'],
  created_at: '2026-11-07T18:00:00Z',
};

test('MOD-2: Beitrag im Feed melden – Grund wählen, Meldung geht an den Server, Beitrag ist weg', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await waitForApp(page);
  await expect(page.getByText('Zander am Abend')).toBeVisible();
  await page.getByRole('button', { name: 'Optionen zu Anna' }).click();
  const sheet = page.getByRole('menu', { name: 'Optionen' });
  await sheet.getByRole('menuitem', { name: 'Melden' }).click();
  const report = page.getByRole('dialog', { name: 'Melden' });
  await expect(report.getByText('Was stimmt mit diesem Beitrag nicht?')).toBeVisible();
  await expect(report.getByRole('button', { name: 'Meldung senden' })).toBeDisabled();
  await report.getByRole('radio', { name: 'Spam oder Werbung' }).check();
  await report.getByRole('textbox', { name: 'Hinweis (optional)' }).fill('Werbung für einen Shop');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page })
      .include('dialog[open]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await report.getByRole('button', { name: 'Meldung senden' }).click();
  await expect(page.getByText(/Wir prüfen die Meldung innerhalb von 24 Stunden/)).toBeVisible();
  await expect(page.getByText('Zander am Abend')).toHaveCount(0);
  expect(calls.reports).toEqual([
    {
      kind: 'post',
      target: 'post-anna-1',
      target_owner: 'u-anna',
      why: 'spam',
      note: 'Werbung für einen Shop',
    },
  ]);
  // bleibt nach dem Neuladen ausgeblendet
  await page.reload();
  await waitForApp(page);
  await expect(page.getByText('Noch keine Beiträge')).toBeVisible();
  expect(errors).toEqual([]);
});

test('MOD-3: Freund blockieren und wieder freigeben – Folgen endet in beide Richtungen, Liste „Blockiert“', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/freunde');
  await waitForApp(page);
  const list = page.getByRole('list', { name: 'Follower (1)' });
  await list.getByRole('button', { name: 'Optionen zu Anna' }).click();
  await page
    .getByRole('menu', { name: 'Optionen' })
    .getByRole('menuitem', { name: 'Anna blockieren' })
    .click();
  const confirm = page.getByRole('dialog', { name: 'Anna blockieren?' });
  await expect(confirm.getByText(/folgt euch dann nicht mehr/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Blockieren' }).click();
  await expect(page.getByText('Anna ist blockiert.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Follower (0)' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Gefolgt (0)' })).toBeVisible();
  const blocked = page.getByRole('region', { name: 'Blockiert' });
  await expect(blocked.getByText('@anna')).toBeVisible();
  expect(calls.blocks.map((b) => b.user_id)).toEqual(['u-anna']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  // Beiträge der blockierten Person sind sofort weg (auch wenn der Server noch einen liefert)
  await page.goto('/feed');
  await expect(page.getByText('Noch keine Beiträge')).toBeVisible();
  await page.goto('/profil/freunde');
  await page.getByRole('region', { name: 'Blockiert' }).getByRole('button', { name: 'Freigeben' }).click();
  await expect(page.getByText('Anna ist nicht mehr blockiert.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Blockiert' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('MOD-4: geteilten Spot melden – auf der Karte und in der Liste ausgeblendet', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [], [{ ...BUHNE }]);
  calls.group.spotLinks.push({ ...LINK_ANNA });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/spots');
  await waitForApp(page);
  const incoming = page.getByRole('tabpanel');
  await incoming.getByRole('button', { name: 'Spots ansehen (1)' }).click();
  await expect(incoming.getByText('Buhne 3')).toBeVisible();
  await incoming.getByRole('button', { name: 'Optionen zu Anna' }).click();
  await page.getByRole('menu', { name: 'Optionen' }).getByRole('menuitem', { name: 'Melden' }).click();
  const report = page.getByRole('dialog', { name: 'Melden' });
  await expect(report.getByText('Was stimmt mit diesem Spot nicht?')).toBeVisible();
  await report.getByRole('radio', { name: 'Daten anderer ohne Zustimmung' }).check();
  await report.getByRole('button', { name: 'Meldung senden' }).click();
  await expect(incoming.getByText('Buhne 3')).toHaveCount(0);
  expect(calls.reports).toEqual([
    { kind: 'spot', target: 's-anna-1', target_owner: 'u-anna', why: 'privacy', note: null },
  ]);
  expect(errors).toEqual([]);
});

test('REACT-2: Feed – Daumen hoch und Kommentare bei Annas Beitrag, Annas Kommentar melden', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  calls.likes.set('post-anna-1', { others: 2, mine: false });
  calls.comments.push({
    id: 'c-anna',
    post_id: 'post-anna-1',
    author_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna',
    badges: ['founder'],
    body: 'Bei Sonnenuntergang gefangen',
    created_at: '2026-11-07T18:05:00Z',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await waitForApp(page);
  const card = page.getByRole('article', { name: /Beitrag von Anna/ });
  await expect(card.getByText('2 „Gefällt mir“-Angaben')).toBeVisible();
  await card.getByRole('button', { name: 'Gefällt mir' }).click();
  await expect(card.getByRole('button', { name: 'Gefällt mir' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByText('3 „Gefällt mir“-Angaben')).toBeVisible();
  await expect.poll(() => calls.likes.get('post-anna-1')?.mine).toBe(true);

  await card.getByRole('button', { name: '1 Kommentar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kommentare' });
  await expect(sheet.getByText('Bei Sonnenuntergang gefangen')).toBeVisible();
  await expect(sheet.getByRole('img', { name: /Abzeichen: Founder/ })).toBeVisible();
  // fremden Kommentar darf ich nicht löschen, aber melden
  await expect(sheet.getByRole('button', { name: 'Kommentar löschen' })).toHaveCount(0);
  await sheet.getByRole('textbox', { name: 'Kommentar hinzufügen' }).fill('Petri Heil!');
  await sheet.getByRole('button', { name: 'Senden' }).click();
  await expect(sheet.getByText('Petri Heil!')).toBeVisible();
  expect(calls.comments.map((c) => c.body)).toEqual(['Bei Sonnenuntergang gefangen', 'Petri Heil!']);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page })
      .include('dialog[open]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  // eigenen Kommentar löschen
  await sheet.getByRole('button', { name: 'Kommentar löschen' }).click();
  await expect(sheet.getByText('Petri Heil!')).toHaveCount(0);
  expect(calls.comments.map((c) => c.body)).toEqual(['Bei Sonnenuntergang gefangen']);
  // Annas Kommentar melden
  await sheet.getByRole('button', { name: 'Optionen zu Anna' }).click();
  await page.getByRole('menu', { name: 'Optionen' }).getByRole('menuitem', { name: 'Melden' }).click();
  const report = page.getByRole('dialog', { name: 'Melden' });
  await expect(report.getByText('Was stimmt mit diesem Kommentar nicht?')).toBeVisible();
  await report.getByRole('radio', { name: 'Spam oder Werbung' }).check();
  await report.getByRole('button', { name: 'Meldung senden' }).click();
  await expect(sheet.getByText('Bei Sonnenuntergang gefangen')).toHaveCount(0);
  expect(calls.reports).toEqual([
    { kind: 'comment', target: 'c-anna', target_owner: 'u-anna', why: 'spam', note: null },
  ]);
  expect(errors).toEqual([]);
});

test('REACT-3: eigener geteilter Beitrag – Gefällt mir und Kommentare kommen vom Server', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  await page.getByLabel('Text').fill('Barsch am Morgen');
  await page.getByRole('button', { name: 'Posten' }).click();
  await page.getByRole('list', { name: 'Beiträge' }).getByRole('link').first().click();
  await openPostMenu(page);
  await expect(page.getByRole('status').filter({ hasText: 'Auf dem Server gesichert' })).toBeVisible();
  await closePostMenu(page);
  const postId = [...calls.posts.keys()][0] ?? '';
  await page.getByRole('button', { name: 'Gefällt mir' }).click();
  await expect.poll(() => calls.likes.get(postId)?.mine).toBe(true);
  await page.getByRole('button', { name: 'Kommentieren' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kommentare' });
  await sheet.getByRole('textbox', { name: 'Kommentar hinzufügen' }).fill('Schöner Morgen');
  await sheet.getByRole('button', { name: 'Senden' }).click();
  await expect(sheet.getByText('Schöner Morgen')).toBeVisible();
  expect(calls.comments.map((c) => [c.post_id, c.body])).toEqual([[postId, 'Schöner Morgen']]);
  // Zahl am Bild = Zahl in der Liste: genau ein Kommentar, nie doppelt gezählt
  await expect(page.getByRole('button', { name: '1 Kommentar ansehen' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Alle \d+ Kommentare ansehen$/ })).toHaveCount(0);
  // lokal wurde nichts gespeichert
  const local = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('fangpunkt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('postComments').objectStore('postComments').count();
          req.onsuccess = () => resolve(req.result);
        };
      }),
  );
  expect(local).toBe(0);
  expect(errors).toEqual([]);
});

test('MODA-2: Moderationsbereich – Meldung ansehen, Inhalt löschen, sperren (7 Tage), Sperre aufheben, erledigt', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.mod.moderator = true;
  calls.mod.reports.push({
    id: 'r-1',
    target_type: 'comment',
    target_id: 'c-bad',
    reason: 'abuse',
    details: 'Beleidigt andere',
    status: 'open',
    created_at: '2026-11-05T10:00:00Z',
    reporter: 'u-ben',
    reporter_name: 'Ben',
    target_user: 'u-anna',
    target_name: 'Anna',
    target_username: 'anna',
    target_banned: false,
    open_against: 1,
  });
  // zweite Meldung: Beitrag, der ausgeblendet und wiederhergestellt wird
  calls.mod.reports.push({
    id: 'r-2',
    target_type: 'post',
    target_id: 'p-bad',
    reason: 'spam',
    details: null,
    status: 'open',
    created_at: '2026-11-04T10:00:00Z',
    reporter: 'u-ben',
    reporter_name: 'Ben',
    target_user: 'u-otto',
    target_name: 'Otto',
    target_username: 'otto',
    target_banned: false,
    open_against: 1,
  });
  calls.mod.content.set('p-bad', {
    author: 'u-otto',
    body: 'Billige Köder hier',
    photo_paths: [],
    post_id: 'p-bad',
    extra: 'public',
    created_at: '2026-11-04T09:00:00Z',
  });
  calls.mod.content.set('c-bad', {
    author: 'u-anna',
    body: 'Du bist ein schlechter Angler',
    photo_paths: null,
    post_id: 'p-1',
    extra: 'Zander am Abend',
    created_at: '2026-11-05T09:00:00Z',
  });
  calls.mod.users.set('u-anna', {
    user_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna',
    banned: false,
    ban_until: null,
    ban_reason: null,
    posts: 1,
    comments: 1,
    spots: 0,
    reports_against: 1,
    joined: '2026-11-01T08:00:00Z',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/mehr');
  await waitForApp(page);
  await page.getByRole('link', { name: /^Moderation/ }).click();
  // eigener Admin-Bereich: Übersicht mit echten Zahlen, eigene Leiste statt der normalen (nie beide)
  await expect(page).toHaveURL(/\/moderation$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  const adminNav = page.getByRole('navigation', { name: 'Admin-Navigation' });
  await expect(adminNav.getByRole('link')).toHaveText(['Übersicht', 'Meldungen2', 'Nutzer', 'Verwaltung']);
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toHaveCount(0);
  const kpis = page.getByRole('group', { name: 'Kennzahlen' });
  await expect(kpis.getByText('Offene Meldungen')).toBeVisible();
  await expect(kpis.getByText('In Bearbeitung (folgt)')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await adminNav.getByRole('link', { name: /Meldungen/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Meldungen' })).toBeVisible();
  await page.getByRole('link', { name: /Kommentar: Beleidigung/ }).click();
  await expect(page).toHaveURL(/\/moderation\/meldungen\/r-1$/);
  await expect(adminNav.getByRole('link', { name: /Meldungen/ })).toHaveClass(/active/);
  await expect(page.getByText('Du bist ein schlechter Angler')).toBeVisible();
  await expect(page.getByText('Beleidigt andere')).toBeVisible();
  await expect(page.getByText('Unter dem Beitrag: „Zander am Abend“')).toBeVisible();
  // meldende Person erst auf Knopfdruck (wird protokolliert)
  await expect(page.getByText('Ben (@ben)')).toHaveCount(0);
  await page.getByRole('button', { name: 'Anzeigen' }).click();
  await expect(page.getByText('Ben (@ben)')).toBeVisible();
  // in Bearbeitung nehmen
  await page.getByRole('button', { name: 'In Bearbeitung nehmen' }).click();
  await expect(page.getByText('Meldung ist jetzt in Bearbeitung.')).toBeVisible();
  await expect(page.getByText('in Bearbeitung', { exact: true }).first()).toBeVisible();
  const history = page.getByRole('region', { name: 'Verlauf' });
  await expect(history.getByText('In Bearbeitung genommen')).toBeVisible();
  await expect(history.getByText('Meldende Person angesehen')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Inhalt entfernen: nur mit Begründung
  await page.getByRole('button', { name: 'Endgültig entfernen' }).click();
  const remove = page.getByRole('dialog', { name: 'Inhalt endgültig entfernen?' });
  await expect(remove.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
  await remove.getByRole('textbox', { name: /Begründung/ }).fill('Beleidigung');
  await remove.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Dieser Inhalt ist nicht mehr vorhanden', { exact: false })).toBeVisible();

  // Sperren: Grund ist Pflicht, Dauer 7 Tage
  await page.getByRole('button', { name: 'Sperren' }).click();
  const ban = page.getByRole('dialog', { name: 'Anna sperren' });
  await expect(ban.getByRole('radio', { name: '7 Tage' })).toBeChecked();
  await expect(ban.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
  await ban.getByRole('textbox', { name: /Grund/ }).fill('Beleidigungen');
  await ban.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Gesperrt. Die Person bekommt eine Mail.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sperre aufheben' })).toBeVisible();
  expect(calls.mod.users.get('u-anna')?.banned).toBe(true);

  // Konto-Seite: Sperre mit Restzeit, Protokoll, Aufheben
  await page.getByRole('link', { name: 'Alles von dieser Person ansehen' }).click();
  await expect(page.getByText(/Gesperrt bis/)).toBeVisible();
  const protocol = page.getByRole('region', { name: 'Protokoll' });
  await expect(protocol.getByText('Kommentar gelöscht')).toBeVisible();
  await expect(protocol.getByText('Gesperrt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sperre aufheben' }).click();
  await page
    .getByRole('dialog', { name: 'Sperre von Anna aufheben?' })
    .getByRole('button', { name: 'Bestätigen' })
    .click();
  await expect(page.getByText('Sperre aufgehoben. Die Person bekommt eine Mail.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sperren' })).toBeVisible();
  expect(calls.mod.users.get('u-anna')?.banned).toBe(false);

  // zurück zur Meldung und erledigen
  await page.goto('/mehr/moderation/r-1');
  await page.getByRole('button', { name: 'Meldung erledigt' }).click();
  await page
    .getByRole('dialog', { name: 'Meldung erledigt' })
    .getByRole('button', { name: 'Bestätigen' })
    .click();
  await expect(page.getByText('Meldung als erledigt markiert.')).toBeVisible();
  // Beitrag ausblenden und wiederherstellen (zweite Meldung)
  await page.goto('/moderation/meldungen');
  await page.getByRole('combobox', { name: 'Art' }).selectOption('post');
  await expect(page.getByRole('link', { name: /Kommentar:/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Beitrag: Spam/ }).click();
  await page.getByRole('button', { name: 'Ausblenden' }).click();
  const hide = page.getByRole('dialog', { name: 'Beitrag ausblenden?' });
  await hide.getByRole('textbox', { name: /Begründung/ }).fill('Werbung');
  await hide.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(
    page.getByText(/Ausgeblendet – nur die Person selbst sieht ihn noch. Grund: Werbung/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Wiederherstellen' }).click();
  await page
    .getByRole('dialog', { name: 'Beitrag wiederherstellen?' })
    .getByRole('button', { name: 'Bestätigen' })
    .click();
  await expect(page.getByRole('button', { name: 'Ausblenden' })).toBeVisible();
  await page.getByRole('button', { name: 'Kein Verstoß – schließen' }).click();
  await page
    .getByRole('dialog', { name: 'Ohne Verstoß schließen' })
    .getByRole('button', { name: 'Bestätigen' })
    .click();
  await expect(page.getByText('Meldung ohne Verstoß geschlossen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wieder öffnen' })).toBeVisible();

  // alter Link (z. B. aus einer Meldungs-Mail) landet im Admin-Bereich
  await page.goto('/mehr/moderation');
  await expect(page).toHaveURL(/\/moderation$/);
  await expect(page.getByText('Keine offenen Meldungen – alles erledigt.')).toBeVisible();
  expect(calls.mod.log.map((l) => l.action)).toEqual([
    'view_reporter',
    'in_progress',
    'delete_comment',
    'ban',
    'unban',
    'resolve',
    'hide_post',
    'restore_post',
    'resolve',
  ]);
  // Verwaltung → Systemnachrichten (Hinweis-Mail ist dorthin umgezogen)
  await adminNav.getByRole('link', { name: 'Verwaltung' }).click();
  await page.getByRole('link', { name: /Systemnachrichten/ }).click();
  await expect(page.getByRole('heading', { name: 'Hinweis-Mail: Anmeldung mit Passwort' })).toBeVisible();
  // „Zur App“: zurück, normale Leiste wieder da, weiter angemeldet
  await page.getByRole('link', { name: 'Admin-Bereich verlassen, zurück zur App' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mehr' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Admin-Navigation' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Konto.*Angemeldet/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('MODA-3: ohne Moderatoren-Recht kein Eintrag unter Mehr und kein Zugriff', async ({ page }) => {
  await fakeSupabase(page);
  await signInWithProfile(page, 'kevin');
  await page.goto('/mehr');
  await waitForApp(page);
  await expect(page.getByRole('link', { name: /^Konto/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Moderation/ })).toHaveCount(0);
  await page.goto('/mehr/moderation');
  await expect(page.getByText('Diesen Bereich sehen nur Moderatoren.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Admin-Navigation' })).toHaveCount(0);
  await page.goto('/moderation/meldungen/r-1');
  await expect(page.getByText('Diesen Bereich sehen nur Moderatoren.')).toBeVisible();
});

/** Kleines JPEG aus dem Browser */
async function jpegFile(page: Page) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('kein Canvas');
    ctx.fillStyle = '#1f7a8c';
    ctx.fillRect(0, 0, 800, 600);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()));
  });
  return { name: 'ich.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) };
}

const avatarKeys = (storage: Map<string, number>) =>
  [...storage.keys()].filter((k) => k.startsWith('avatars/'));

test('AVA-1: Profilbild geht auf den Server – neues ersetzt das alte, Entfernen löscht es; Freunde sehen ihr Bild im Feed', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [], [feedRow({})]);
  calls.avatars.set('u-anna', 'u-anna/0123456789abcdef0123456789abcdef.jpg');
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  // Bild der Freundin im Feed (vom Server, zeitlich begrenzte Adresse)
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  const anna = page.getByRole('article', { name: /^Beitrag von Anna/ });
  await expect(anna.locator('header img')).toHaveJSProperty('naturalWidth', 1);

  // Eigenes Bild wählen → hochladen und eintragen
  const choose = async () => {
    await page.goto('/profil/bearbeiten');
    await waitForApp(page);
    await page.getByLabel('Name').fill('Kevin');
    await page.getByLabel('Profilbild wählen').setInputFiles(await jpegFile(page));
    await page
      .getByRole('dialog', { name: 'Profilbild zuschneiden' })
      .getByRole('button', { name: 'Übernehmen' })
      .click();
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  };
  await choose();
  await expect.poll(() => calls.avatars.get('u-1')).toMatch(/^u-1\/[0-9a-f]{32}\.jpg$/);
  const first = calls.avatars.get('u-1');
  expect(avatarKeys(calls.storage)).toEqual([`avatars/${first}`]);
  expect(calls.storage.get(`avatars/${first}`)).toBeLessThan(1_048_576);

  // Neues Bild: neuer Pfad, altes wird erst danach gelöscht
  await choose();
  await expect.poll(() => calls.avatars.get('u-1')).not.toBe(first);
  await expect.poll(() => avatarKeys(calls.storage)).toEqual([`avatars/${calls.avatars.get('u-1')}`]);

  // Entfernen: auch auf dem Server
  await page.goto('/profil/bearbeiten');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Bild entfernen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => calls.avatars.has('u-1')).toBe(false);
  // die Datei wird erst nach dem Austragen gelöscht
  await expect.poll(() => avatarKeys(calls.storage)).toEqual([]);
  expect(calls.filter((c) => c.endsWith('/rpc/set_my_avatar'))).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('AVA-2: ohne Server-Profil bleibt das Profilbild auf dem Gerät – kein Fehler, kein Upload-Rest', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  await signUp(page);
  await expect(page.getByRole('textbox', { name: 'Nutzername' })).toBeVisible();

  await page.goto('/profil/bearbeiten');
  await waitForApp(page);
  await page.getByLabel('Name').fill('Kevin');
  await page.getByLabel('Profilbild wählen').setInputFiles(await jpegFile(page));
  await page
    .getByRole('dialog', { name: 'Profilbild zuschneiden' })
    .getByRole('button', { name: 'Übernehmen' })
    .click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('main').getByRole('img', { name: 'Profilbild' })).toBeVisible();
  await expect.poll(() => calls.filter((c) => c.endsWith('/rpc/set_my_avatar')).length).toBe(1);
  // abgelehnt (kein Server-Profil): hochgeladene Datei wurde wieder entfernt
  await expect.poll(() => avatarKeys(calls.storage)).toEqual([]);
  expect(calls.avatars.size).toBe(0);
  expect(errors.filter((e) => !e.includes('status of 400'))).toEqual([]);
});

test('MODA-5: Nutzerverwaltung – Konten suchen (Name, E-Mail nur Founder), verwarnen, zurücknehmen, dauerhaft sperren nur mit Passwort', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.mod.moderator = true;
  calls.mod.founder = true;
  const row = (id: string, username: string, name: string, joined: string, reports = 0) => ({
    user_id: id,
    username,
    display_name: name,
    banned: false,
    ban_until: null,
    ban_reason: null,
    posts: 0,
    comments: 0,
    spots: 0,
    reports_against: reports,
    joined,
  });
  calls.mod.users.set('u-anna', row('u-anna', 'anna', 'Anna', '2026-11-08T08:00:00Z', 2));
  calls.mod.users.set('u-otto', row('u-otto', 'otto', 'Otto Barsch', '2026-11-02T08:00:00Z'));
  calls.mod.users.set('u-lena', row('u-lena', 'lena', 'Lena', '2026-10-30T08:00:00Z'));
  calls.mod.emails.set('anna@example.de', 'u-anna');
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/moderation');
  await waitForApp(page);
  // Schnellzugriff „Gemeldete Konten“ öffnet die Liste mit dieser Auswahl
  await page.getByRole('link', { name: 'Gemeldete Konten' }).click();
  await expect(page).toHaveURL(/\/moderation\/nutzer\?auswahl=reported$/);
  await expect(page.getByRole('radio', { name: 'Gemeldet' })).toBeChecked();
  await expect(page.getByRole('link', { name: /Anna/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Otto/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Alle' }).click();
  await expect(page.getByRole('radio', { name: 'Alle' })).toBeChecked();
  await expect(page.getByRole('list').getByRole('link')).toHaveCount(3);
  await expect(page.getByRole('link', { name: /Anna/ })).toContainText('2 Meldungen');
  // Suche: Teil des Namens (mit @), dann E-Mail exakt (Founder) – die E-Mail-Suche wird protokolliert
  const search = page.getByRole('searchbox', { name: 'Konto suchen' });
  await search.fill('@barsch');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await expect(page.getByRole('list').getByRole('link')).toHaveText([/Otto Barsch/]);
  await search.fill('anna@example.de');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await expect(page.getByRole('list').getByRole('link')).toHaveText([/Anna/]);
  expect(calls.mod.log.map((l) => l.action)).toEqual(['search_email']);
  await search.fill('niemand@example.de');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await expect(page.getByText('Kein Konto gefunden.')).toBeVisible();
  await page.getByRole('button', { name: 'Zurücksetzen' }).click();
  await expect(page.getByRole('list').getByRole('link')).toHaveCount(3);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Konto öffnen und verwarnen: Grund ist Pflicht, die Person bekommt eine Mail
  await page.getByRole('link', { name: /Anna/ }).click();
  await expect(page).toHaveURL(/\/moderation\/nutzer\/u-anna$/);
  const warnings = page.getByRole('region', { name: 'Verwarnungen' });
  await expect(warnings.getByText('Keine Verwarnungen.')).toBeVisible();
  await page.getByRole('button', { name: 'Verwarnen' }).click();
  const warn = page.getByRole('dialog', { name: 'Verwarnen' });
  await expect(warn.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
  await warn.getByRole('textbox', { name: /Grund/ }).fill('Beleidigender Kommentar');
  await warn.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Verwarnt. Die Person bekommt eine Mail.')).toBeVisible();
  await expect(warnings.getByText('Beleidigender Kommentar')).toBeVisible();
  await expect(warnings.getByText('aktiv', { exact: true })).toBeVisible();
  await expect(page.getByText('1 aktive Verwarnung')).toBeVisible();
  // zurücknehmen: bleibt im Verlauf sichtbar
  await warnings.getByRole('button', { name: 'Zurücknehmen' }).click();
  const revoke = page.getByRole('dialog', { name: 'Verwarnung zurücknehmen?' });
  await revoke.getByRole('textbox', { name: /Notiz/ }).fill('Irrtum');
  await revoke.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Verwarnung zurückgenommen.')).toBeVisible();
  await expect(warnings.getByText('zurückgenommen', { exact: true })).toBeVisible();
  await expect(warnings.getByText('Zurückgenommen: Irrtum')).toBeVisible();
  await expect(page.getByText('1 aktive Verwarnung')).toHaveCount(0);

  // Dauerhaft sperren: nur mit dem eigenen Passwort (frische Anmeldung, der Server prüft das)
  await page.getByRole('button', { name: 'Sperren' }).click();
  const ban = page.getByRole('dialog', { name: 'Anna sperren' });
  await ban.getByRole('textbox', { name: /Grund/ }).fill('Wiederholte Beleidigungen');
  await expect(ban.getByLabel('Dein Passwort')).toHaveCount(0);
  await ban.getByRole('radio', { name: 'Dauerhaft' }).check({ force: true });
  await expect(ban.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
  await ban.getByLabel('Dein Passwort').fill('falsches Passwort 1');
  await ban.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(ban.getByText('Das Passwort stimmt nicht.')).toBeVisible();
  expect(calls.mod.users.get('u-anna')?.banned).toBe(false);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await animationsDone(ban);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await ban.getByLabel('Dein Passwort').fill(PASSWORD);
  await ban.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Gesperrt. Die Person bekommt eine Mail.')).toBeVisible();
  await expect(page.getByText('Dauerhaft gesperrt')).toBeVisible();
  expect(calls.mod.users.get('u-anna')).toMatchObject({ banned: true, ban_until: null });
  // in der Liste unter „Gesperrt“
  await page
    .getByRole('navigation', { name: 'Admin-Navigation' })
    .getByRole('link', { name: 'Nutzer' })
    .click();
  await expect(page.getByRole('list').getByRole('link')).toHaveCount(3);
  await page.getByRole('radio', { name: 'Gesperrt' }).click();
  await expect(page.getByRole('radio', { name: 'Gesperrt' })).toBeChecked();
  await expect(page.getByRole('list').getByRole('link')).toHaveText([/Anna.*dauerhaft gesperrt/]);
  expect(calls.mod.log.map((l) => l.action)).toEqual([
    'search_email',
    'search_email',
    'warn',
    'revoke_warning',
    'ban',
  ]);
  // erwartet: 400 auf das falsche Passwort
  expect(errors.filter((e) => !/status of 400/.test(e))).toEqual([]);
});

test('MODA-6: Verwaltung – Nutzernamen sperren und freigeben, Protokoll, Statistik, Rollen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.mod.moderator = true;
  calls.mod.founder = true;
  calls.mod.users.set('u-hass', {
    user_id: 'u-hass',
    username: 'hass.angler',
    display_name: 'Hans',
    banned: false,
    ban_until: null,
    ban_reason: null,
    posts: 0,
    comments: 0,
    spots: 0,
    reports_against: 0,
    joined: '2026-11-08T08:00:00Z',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/moderation/verwaltung');
  await waitForApp(page);
  // gesperrte Nutzernamen: Punkte/Unterstriche zählen nicht, bestehende Konten werden gezählt, nicht geändert
  await page.getByRole('link', { name: /Gesperrte Nutzernamen/ }).click();
  await expect(page.getByText('Noch keine gesperrten Wörter.')).toBeVisible();
  const word = page.getByRole('textbox', { name: 'Wort' });
  await word.fill('ä');
  await expect(page.getByText('Mindestens 2 Zeichen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sperren' })).toBeDisabled();
  await word.fill('H.a_ss');
  await page.getByRole('textbox', { name: /Notiz/ }).fill('Hassrede');
  await page.getByRole('button', { name: 'Sperren' }).click();
  await expect(page.getByText('Gesperrt.', { exact: true })).toBeVisible();
  const item = page.getByRole('listitem').filter({ hasText: 'Hassrede' });
  await expect(item).toContainText('hass');
  await expect(item).toContainText('enthält');
  await expect(item).toContainText('1 bestehendes Konto');
  await word.fill('hass');
  await expect(page.getByText('Dieses Wort ist schon gesperrt.')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await item.getByRole('button', { name: 'Freigeben' }).click();
  await page
    .getByRole('dialog', { name: '„hass“ wieder erlauben?' })
    .getByRole('button', { name: 'Bestätigen' })
    .click();
  await expect(page.getByText('Wieder erlaubt.')).toBeVisible();
  await expect(page.getByText('Noch keine gesperrten Wörter.')).toBeVisible();

  // Protokoll: neueste zuerst, nach Aktion filterbar
  await page.goto('/moderation/verwaltung');
  await page.getByRole('link', { name: /Moderationsprotokoll/ }).click();
  const log = page.getByRole('list', { name: 'Moderationsprotokoll' });
  await expect(log.getByRole('listitem')).toHaveCount(2);
  await expect(log.getByRole('listitem').first()).toContainText('Nutzername freigegeben');
  await page.getByRole('combobox', { name: 'Aktion' }).selectOption('block_name');
  await expect(page).toHaveURL(/aktion=block_name/);
  await expect(log.getByRole('listitem')).toHaveCount(1);
  await expect(log.getByRole('listitem')).toContainText('hass (contains)');

  // Statistik: echte Zahlen, Zeitraum umschaltbar, nur Zahlen
  await page.goto('/moderation/verwaltung');
  await page.getByRole('link', { name: /Statistiken/ }).click();
  const kpis = page.getByRole('group', { name: 'Kennzahlen im Zeitraum' });
  await expect(kpis.getByText('5,5 Std.')).toBeVisible();
  await expect(kpis.getByText('Eingriffe')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Meldungen nach Grund' })).toContainText('Beleidigung');
  await expect(page.getByRole('table')).toContainText('09.11.');
  await page.getByRole('radio', { name: '7 Tage' }).click({ force: true });
  await expect(kpis.getByText('1,3 Tage')).toBeVisible();
  expect(calls.mod.statsCalls).toEqual([30, 7]);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Rollen: eigene Rolle, alle Moderatoren, Vergabe nur im SQL-Editor
  await page.goto('/moderation/verwaltung');
  await page.getByRole('link', { name: /Rollen & Rechte/ }).click();
  await expect(page.getByText('Deine Rolle: Founder')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Lena' })).toContainText('Moderator');
  await expect(page.getByText(/nur im SQL-Editor/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('MODA-7: Community-Regeln – neue Fassung veröffentlichen, angemeldete Nutzer stimmen beim nächsten Start neu zu', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.mod.moderator = true;
  calls.mod.founder = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  // beim Registrieren zugestimmt → wird still auf dem Server nachgetragen, kein zweites Fenster
  await expect.poll(() => calls.mod.consents).toEqual([1]);
  await page.goto('/moderation/verwaltung');
  await waitForApp(page);
  await page.getByRole('link', { name: /Community-Regeln/ }).click();
  await expect(page.getByText(/Aktuell: Fassung 1/)).toBeVisible();
  await expect(page.getByText('1 von 4 Konten haben zugestimmt').first()).toBeVisible();
  // unverändert lässt sich nichts veröffentlichen
  await expect(page.getByRole('button', { name: 'Veröffentlichen' })).toBeDisabled();
  await expect(page.getByText('Noch keine Änderung gegenüber der aktuellen Fassung.')).toBeVisible();
  await page.getByRole('button', { name: 'Regel hinzufügen' }).click();
  await page.getByRole('textbox', { name: 'Regel 6' }).fill('Respektiere Schonzeiten und Mindestmaße.');
  await page.getByRole('button', { name: 'Regel 6 nach oben' }).click();
  await expect(page.getByRole('textbox', { name: 'Regel 5' })).toHaveValue(
    'Respektiere Schonzeiten und Mindestmaße.',
  );
  await expect(page.getByText('Bitte kurz schreiben, was sich ändert.')).toBeVisible();
  await page.getByRole('textbox', { name: /Was ändert sich/ }).fill('Neue Regel zu Schonzeiten.');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  const confirm = page.getByRole('dialog', { name: 'Neue Fassung veröffentlichen?' });
  await expect(confirm).toContainText('Das wird Fassung 2.');
  await confirm.getByRole('button', { name: 'Veröffentlichen' }).click();
  await expect(page.getByText('Fassung 2 ist veröffentlicht.')).toBeVisible();
  await expect(page.getByText(/Aktuell: Fassung 2/)).toBeVisible();
  const history = page.getByRole('region', { name: 'Verlauf' });
  await expect(history.getByText('Neue Regel zu Schonzeiten.')).toBeVisible();
  await expect(history.getByText('Erste Fassung')).toBeVisible();
  expect(calls.mod.rules[1]?.items[4]).toBe('Respektiere Schonzeiten und Mindestmaße.');

  // nächster Start: Fenster mit der Änderung; „Später“ schließt nur, nach dem Neustart erneut, dann zustimmen
  await page.goto('/mehr');
  await waitForApp(page);
  const update = page.getByRole('dialog', { name: 'Neue Regeln der Community' });
  await expect(update).toContainText('Neue Regel zu Schonzeiten.');
  await expect(update).toContainText('Respektiere Schonzeiten und Mindestmaße.');
  await expect(update).toContainText('Fassung 2');
  await update.getByRole('button', { name: 'Später' }).click();
  await expect(update).toBeHidden();
  expect(calls.mod.consents).toEqual([1]);
  await page.reload();
  await waitForApp(page);
  await update.getByRole('button', { name: 'Akzeptieren' }).click();
  await expect(update).toBeHidden();
  await expect.poll(() => calls.mod.consents).toEqual([1, 2]);
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Mehr' })).toBeVisible();
  await expect(update).toHaveCount(0);
  // Seite „Regeln der Community“ zeigt die neue Fassung
  await page.goto('/mehr/regeln');
  await expect(page.getByText('Respektiere Schonzeiten und Mindestmaße.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('MODA-8: Einspruch gegen eine Sperre – über den Link aus der Mail ohne Anmeldung, Entscheidung im Admin-Bereich', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  const T_CARL = 'c'.repeat(64);
  const T_OTTO = 'd'.repeat(64);
  const banned = (id: string, username: string, name: string, until: string | null, reason: string) => ({
    user_id: id,
    username,
    display_name: name,
    banned: true,
    ban_until: until,
    ban_reason: reason,
    posts: 0,
    comments: 0,
    spots: 0,
    reports_against: 1,
    joined: '2026-11-01T08:00:00Z',
  });
  calls.mod.users.set('u-carl', banned('u-carl', 'carl', 'Carl', null, 'Beleidigungen'));
  calls.mod.users.set('u-otto', banned('u-otto', 'otto', 'Otto', '2026-11-17T10:00:00Z', 'Spam'));
  calls.mod.appealTokens.set(T_CARL, { user: 'u-carl', used: false });
  calls.mod.appealTokens.set(T_OTTO, { user: 'u-otto', used: false });
  await page.setViewportSize({ width: 390, height: 844 });
  // ungültiger Link: keine Anfrage, klarer Hinweis
  await page.goto('/einspruch?t=kaputt');
  await waitForApp(page);
  await expect(page.getByText(/Dieser Link ist ungültig oder abgelaufen/)).toBeVisible();
  // gültiger Link ohne Anmeldung: Sperre sehen, Begründung Pflicht (mind. 10 Zeichen), einmal senden
  await page.goto(`/einspruch?t=${T_CARL}`);
  await waitForApp(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Einspruch gegen die Sperre' })).toBeVisible();
  await expect(page.getByText('Dauerhaft gesperrt')).toBeVisible();
  await expect(page.getByText('Grund: Beleidigungen')).toBeVisible();
  const text = page.getByRole('textbox', { name: 'Deine Begründung' });
  await text.fill('kurz');
  await expect(page.getByRole('button', { name: 'Einspruch senden' })).toBeDisabled();
  await text.fill('Das war ein Missverständnis, ich habe niemanden beleidigt.');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Einspruch senden' }).click();
  await expect(page.getByText(/Dein Einspruch ist angekommen/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/schon Einspruch eingelegt/)).toBeVisible();
  await expect(page.getByText('Er wird noch geprüft.')).toBeVisible();
  // zweiter Einspruch (anderes Konto)
  await page.goto(`/einspruch?t=${T_OTTO}`);
  await page
    .getByRole('textbox', { name: 'Deine Begründung' })
    .fill('Ich habe keine Werbung gemacht, bitte prüfen.');
  await page.getByRole('button', { name: 'Einspruch senden' }).click();
  await expect(page.getByText(/Dein Einspruch ist angekommen/)).toBeVisible();

  // Moderator entscheidet: ablehnen nur mit Begründung, annehmen hebt die Sperre auf
  calls.mod.moderator = true;
  calls.mod.founder = true;
  await signInWithProfile(page, 'kevin');
  await page.goto('/moderation/verwaltung');
  await waitForApp(page);
  await page.getByRole('link', { name: /Einsprüche/ }).click();
  const carl = page.getByRole('listitem').filter({ hasText: 'Carl' });
  await expect(carl).toContainText('Das war ein Missverständnis');
  await expect(carl).toContainText('dauerhaft gesperrt');
  await carl.getByRole('button', { name: 'Ablehnen' }).click();
  const reject = page.getByRole('dialog', { name: 'Einspruch ablehnen?' });
  await expect(reject.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
  await reject.getByRole('textbox', { name: /Begründung/ }).fill('Die Beleidigungen sind belegt.');
  await reject.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Abgelehnt. Die Person bekommt eine Mail.')).toBeVisible();
  const otto = page.getByRole('listitem').filter({ hasText: 'Otto' });
  await otto.getByRole('button', { name: 'Annehmen' }).click();
  await page
    .getByRole('dialog', { name: 'Einspruch annehmen?' })
    .getByRole('button', { name: 'Bestätigen' })
    .click();
  await expect(page.getByText('Angenommen. Die Sperre ist aufgehoben.')).toBeVisible();
  await expect(page.getByText('Keine offenen Einsprüche.')).toBeVisible();
  expect(calls.mod.users.get('u-otto')?.banned).toBe(false);
  expect(calls.mod.users.get('u-carl')?.banned).toBe(true);
  await page.getByRole('radio', { name: 'Alle' }).click();
  await expect(page.getByText(/Abgelehnt von Kevin/)).toBeVisible();
  await expect(page.getByText(/Begründung: Die Beleidigungen sind belegt\./)).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(calls.mod.log.map((l) => l.action)).toEqual(['appeal_reject', 'appeal_accept', 'unban']);
  expect(errors).toEqual([]);
});

test('MODA-4: Moderator entfernt ein unpassendes Profilbild – mit Bestätigung, Datei weg, im Protokoll', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.mod.moderator = true;
  calls.mod.users.set('u-anna', {
    user_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna',
    banned: false,
    ban_until: null,
    ban_reason: null,
    posts: 0,
    comments: 0,
    spots: 0,
    reports_against: 1,
    joined: '2026-11-01T08:00:00Z',
  });
  const path = 'u-anna/0123456789abcdef0123456789abcdef.jpg';
  calls.avatars.set('u-anna', path);
  calls.storage.set(`avatars/${path}`, 1000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/moderation/nutzer/u-anna');
  await waitForApp(page);
  await expect(page.getByRole('main').getByRole('img', { name: 'Profilbild' })).toHaveJSProperty(
    'naturalWidth',
    1,
  );
  await page.getByRole('button', { name: 'Profilbild entfernen' }).click();
  await expect(page.getByRole('dialog', { name: 'Profilbild entfernen?' })).toBeVisible();
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Profilbild entfernt.')).toBeVisible();
  expect(calls.avatars.has('u-anna')).toBe(false);
  expect(avatarKeys(calls.storage)).toEqual([]);
  expect(calls.mod.log.at(-1)?.action).toBe('delete_avatar');
  await expect(page.getByRole('button', { name: 'Profilbild entfernen' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('FEED-4: Doppeltipp im Feed – Hecht schwimmt zum Daumen, „Gefällt mir“ geht genau einmal an den Server', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  calls.likes.set('post-anna-1', { others: 2, mine: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await waitForApp(page);
  const card = page.getByRole('article', { name: /Beitrag von Anna/ });
  const photo = card.getByRole('listitem').first();
  await expect(card.getByText('2 „Gefällt mir“-Angaben')).toBeVisible();
  await photo.dblclick();
  await photo.dblclick();
  await expect(card.getByRole('button', { name: 'Gefällt mir' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByText('3 „Gefällt mir“-Angaben')).toBeVisible();
  await page.waitForTimeout(1500);
  await photo.dblclick();
  await page.waitForTimeout(1300);
  expect(calls.filter((c) => c.endsWith('/rpc/toggle_like'))).toHaveLength(1);
  expect(calls.likes.get('post-anna-1')?.mine).toBe(true);
  expect(errors).toEqual([]);
});

test('FEED-7: Fotos wischen und Punkte gedrückt halten – das Karussell folgt von Foto zu Foto', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fakeSupabase(
    page,
    [],
    [{ ...ANNA }],
    [{ ...FEED_ANNA, photo_paths: ['u-anna/post-anna-1/1.jpg', 'u-anna/post-anna-1/2.jpg'] }],
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await waitForApp(page);
  const card = page.getByRole('article', { name: /Beitrag von Anna/ });
  const list = card.getByRole('list', { name: /Fotos/ });
  const dots = card.locator('[data-dot]');
  await expect(dots).toHaveCount(2);
  // die Punkte nicht unter der schwebenden Leiste
  await dots.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // wie weit die erste Seite nach links geschoben ist (0 = erstes Foto, Rahmenbreite = zweites Foto)
  const shift = () =>
    list.evaluate((el) =>
      Math.round(el.getBoundingClientRect().left - (el.children[0] as HTMLElement).getBoundingClientRect().left),
    );
  const width = await list.evaluate((el) => Math.round(el.clientWidth));
  expect(await shift()).toBe(0);

  // 1) ziehen (Maus wie Finger): weit genug → nächstes Foto, danach zurück
  const box = await list.boundingBox();
  if (!box) throw new Error('Karussell nicht sichtbar');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 300, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, y, { steps: 6 });
  expect(await shift()).toBeGreaterThan(100);
  await page.mouse.up();
  await expect.poll(shift).toBe(width);
  await page.mouse.move(box.x + 100, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(shift).toBe(0);

  // 2) Pfeiltaste
  await list.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(shift).toBe(width);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(shift).toBe(0);

  // 3) Punkte gedrückt halten und bewegen
  await dots.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const pos = async (i: number) => {
    const b = await dots.nth(i).boundingBox();
    return { x: (b?.x ?? 0) + (b?.width ?? 0) / 2, y: (b?.y ?? 0) + (b?.height ?? 0) / 2 };
  };
  const a = await pos(0);
  const b = await pos(1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  expect(await shift()).toBe(0);
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await expect.poll(shift).toBe(width);
  // Finger weit rechts neben den Punkten: bleibt beim letzten Foto
  await page.mouse.move(b.x + 150, b.y, { steps: 3 });
  await expect.poll(shift).toBe(width);
  await page.mouse.move(a.x, a.y, { steps: 4 });
  await expect.poll(shift).toBe(0);
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('FEED-5: Fischart und Länge – gehen mit dem Beitrag auf den Server und stehen im Feed', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(
    page,
    [],
    [{ ...ANNA }],
    [
      { ...FEED_ANNA, species_id: 'zander', length_cm: 71 },
      { ...FEED_ANNA, id: 'post-anna-2', created_at: '2026-11-06T18:00:00Z', caption: 'Ohne Angaben' },
    ],
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await waitForApp(page);
  await expect(
    page
      .getByRole('article', { name: /Beitrag von Anna/ })
      .first()
      .getByText('Zander · 71 cm'),
  ).toBeVisible();
  await expect(
    page
      .getByRole('article', { name: /Beitrag von Anna/ })
      .nth(1)
      .getByText(/ · \d+ cm|Zander/),
  ).toHaveCount(0);

  // eigener Beitrag mit Fischart und Länge → hochgeladen mit species_id / length_cm
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpegFile(page));
  await page.getByRole('button', { name: /^Fischart & Länge/ }).click();
  const info = page.getByRole('dialog', { name: 'Fischart & Länge' });
  await info.getByLabel('Fischart').selectOption({ label: 'Hecht' });
  await info.getByLabel('Länge in cm').fill('92');
  await info.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Posten' }).click();
  await expect.poll(() => [...calls.posts.values()].length).toBe(1);
  const sent = [...calls.posts.values()][0] as unknown as { species_id: string; length_cm: number };
  expect(sent.species_id).toBe('pike');
  expect(sent.length_cm).toBe(92);
  expect(errors).toEqual([]);
});

const DISCOVER_OTTO = {
  id: 'post-otto-1',
  author_id: 'u-otto',
  username: 'otto',
  display_name: 'Otto',
  badges: [],
  caption: 'Barsch vom Boot',
  visibility: 'public',
  photo_paths: ['u-otto/post-otto-1/1.jpg'],
  created_at: '2026-10-01T08:00:00Z',
  shared_at: '2026-11-08T09:00:00Z',
  stranger: true,
};

test('DISC-1: Entdecken – Reiter im Feed zeigt öffentliche Beiträge anderer, leerer Zustand', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA, DISCOVER_OTTO]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  await page.goto('/feed');
  await waitForApp(page);
  await expect(page.getByRole('article', { name: /Beitrag von Anna/ })).toBeVisible();
  await expect(page.getByRole('article', { name: /Beitrag von Otto/ })).toHaveCount(0);

  await page
    .getByRole('navigation', { name: 'Feed-Ansicht' })
    .getByRole('link', { name: 'Entdecken' })
    .click();
  await expect(page).toHaveURL(/\/feed\/entdecken$/);
  const otto = page.getByRole('article', { name: /Beitrag von Otto/ });
  await expect(otto.getByText('Barsch vom Boot')).toBeVisible();
  await expect(page.getByRole('article', { name: /Beitrag von Anna/ })).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }),
  ).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('DISC-1: Entdecken ohne öffentliche Beiträge zeigt den leeren Zustand', async ({ page }) => {
  await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed/entdecken');
  await waitForApp(page);
  await expect(page.getByText('Noch nichts zu entdecken')).toBeVisible();
});

const BEN: FakeFriend = {
  request_id: 'r-ben',
  user_id: 'u-ben',
  username: 'ben',
  display_name: 'Ben',
  status: 'accepted',
  direction: 'outgoing',
  badges: [],
  since: '2026-11-05T09:00:00Z',
};

test('GRP-1: Freunde zur Session einladen – Visitenkarten mit Stand und Erfolgen, Zusage erscheint', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }, { ...BEN }]);
  // Annas Erfolge sind für Freunde freigegeben; Ben hat nichts erreicht bzw. nichts freigegeben
  calls.people.achievements.set('u-anna', [
    { visible: true, key: 'first', unlocked_at: '2026-10-01T10:00:00+00:00' },
    { visible: true, key: 'pike:silver', unlocked_at: '2026-10-20T10:00:00+00:00' },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  await page.goto('/fangbuch/sessions');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Session starten' }).first().click();
  const together = page.getByRole('link', { name: /Gemeinsam angeln/ });
  await expect(together).toContainText('Lade Freunde zu dieser Session ein.');
  await together.click();

  await expect(page.getByRole('heading', { level: 1, name: 'Gemeinsam angeln' })).toBeVisible();
  await expect(page.getByText('Noch 9 Plätze frei.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('checkbox', { name: /Anna/ }).check();
  await expect(page.getByText('Noch 8 Plätze frei.')).toBeVisible();
  await page.getByRole('button', { name: '1 Person einladen' }).click();

  // Visitenkarten: Gastgeber und Eingeladene, ohne E-Mail-Adresse
  await expect(page.getByText('1 Person eingeladen.')).toBeVisible();
  const members = page.getByRole('list', { name: 'Dabei' });
  const kevin = members.getByRole('region', { name: 'Kevin' });
  await expect(kevin.getByText('@kevin · du')).toBeVisible();
  await expect(kevin.getByText('Gastgeber')).toBeVisible();
  const anna = members.getByRole('region', { name: 'Anna' });
  await expect(anna.getByText('@anna', { exact: true })).toBeVisible();
  await expect(anna.getByText('Eingeladen', { exact: true })).toBeVisible();
  // an der Stelle der E-Mail stehen die erreichten Erfolge, klein
  await expect(anna.getByRole('group', { name: 'Erfolge' }).getByRole('img')).toHaveCount(2);
  await expect(anna.getByRole('img', { name: 'Erster Fang' })).toBeVisible();
  await expect(anna.getByRole('img', { name: 'Hecht: Silber' })).toBeVisible();
  await expect(members).not.toContainText('@example');
  expect(calls.group.sessions).toHaveLength(1);
  expect(calls.group.members.get('g-1')?.map((m) => m.user_id)).toEqual(['u-1', 'u-anna']);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // Anna sagt zu: beim nächsten Laden steht sie als „Dabei“ da, Ben (nicht eingeladen) fehlt
  const server = calls.group.members.get('g-1');
  const entry = server?.find((m) => m.user_id === 'u-anna');
  if (entry) entry.status = 'joined';
  await page.reload();
  await waitForApp(page);
  await expect(
    page
      .getByRole('list', { name: 'Dabei' })
      .getByRole('region', { name: 'Anna' })
      .getByText('Dabei', { exact: true }),
  ).toBeVisible();

  // zurück in der Session: Stand in der Zeile; Beenden beendet als Gastgeber auch die gemeinsame Session
  await page.goBack();
  await expect(page.getByRole('link', { name: /Gemeinsam angeln.*2 dabei/ })).toBeVisible();
  await page.getByRole('button', { name: 'Session beenden' }).click();
  await expect.poll(() => [...calls.group.ended]).toEqual(['g-1']);
  expect(errors).toEqual([]);
});

test('GRP-2: Einladung annehmen startet eine eigene Session, Verlassen löst nur die Verknüpfung', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.group.sessions.push({
    id: 'g-anna',
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title: 'Abendansitz',
    water_name: null,
    started_at: '2026-11-06T16:00:00Z',
    ended_at: null,
    my_status: 'invited',
    joined_count: 1,
  });
  calls.group.members.set('g-anna', [
    { user_id: 'u-anna', username: 'anna', display_name: 'Anna', status: 'joined', is_host: true },
    { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'invited', is_host: false },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  await page.goto('/fangbuch/sessions');
  await waitForApp(page);
  await expect(page.getByText('Anna lädt dich zum gemeinsamen Angeln ein')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('button', { name: 'Zusagen' }).click();

  await expect(page.getByRole('heading', { level: 2, name: 'Abendansitz' })).toBeVisible();
  await expect(page.getByText('Session läuft').first()).toBeVisible();
  await page.getByRole('link', { name: /Gemeinsam angeln/ }).click();
  const members = page.getByRole('list', { name: 'Dabei' });
  await expect(members.getByRole('region', { name: 'Anna' }).getByText('Gastgeber')).toBeVisible();
  const kevin = members.getByRole('region', { name: 'Kevin' });
  await expect(kevin.getByText('@kevin · du')).toBeVisible();
  await expect(kevin.getByText('Dabei', { exact: true })).toBeVisible();
  expect(calls.group.responses).toEqual([{ session: 'g-anna', accept: true }]);
  // nur der Gastgeber lädt ein
  await expect(page.getByRole('button', { name: /einladen/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Gemeinsame Session verlassen' }).click();
  await expect(page.getByText('Du hast die gemeinsame Session verlassen.')).toBeVisible();
  expect(calls.group.left).toEqual(['g-anna']);
  await page.goBack();
  await expect(page.getByText('Session läuft').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('GRP-2: Einladung ablehnen', async ({ page }) => {
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.group.sessions.push({
    id: 'g-anna',
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title: null,
    water_name: 'Baldeneysee',
    started_at: '2026-11-06T16:00:00Z',
    ended_at: null,
    my_status: 'invited',
    joined_count: 1,
  });
  await signInWithProfile(page, 'kevin');
  await page.goto('/fangbuch/sessions');
  await waitForApp(page);
  await expect(page.getByText(/Baldeneysee · seit/)).toBeVisible();
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(page.getByText('Einladung abgelehnt.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zusagen' })).toHaveCount(0);
  expect(calls.group.responses).toEqual([{ session: 'g-anna', accept: false }]);
});

const HIGHLIGHT_ANNA = {
  id: 'post-anna-hl',
  author_id: 'u-anna',
  username: 'anna',
  display_name: 'Anna',
  badges: [],
  caption: 'Erster Zander des Abends',
  visibility: 'friends',
  photo_paths: ['u-anna/post-anna-hl/1.jpg'],
  created_at: '2026-11-06T17:30:00Z',
  group_session_id: 'g-anna',
  group_title: 'Abendansitz',
};

test('GRP-3: Highlights – sichtbar in der Session und im Feed, eigener Fang als Highlight geteilt', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [HIGHLIGHT_ANNA]);
  calls.group.sessions.push({
    id: 'g-anna',
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title: 'Abendansitz',
    water_name: null,
    started_at: '2026-11-06T16:00:00Z',
    ended_at: null,
    my_status: 'invited',
    joined_count: 1,
  });
  calls.group.members.set('g-anna', [
    { user_id: 'u-anna', username: 'anna', display_name: 'Anna', status: 'joined', is_host: true },
    { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'invited', is_host: false },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/fangbuch/sessions');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Zusagen' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Abendansitz' })).toBeVisible();
  const sessionId = new URL(page.url()).pathname.split('/').pop() ?? '';

  // Annas Highlight auf der Seite „Gemeinsam angeln“
  await page.getByRole('link', { name: /Gemeinsam angeln/ }).click();
  const highlights = page.getByRole('region', { name: 'Highlights' });
  await expect(highlights.getByText('Erster Zander des Abends')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Dabei' }).getByRole('region')).toHaveCount(2);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // im Feed mit Kennzeichnung
  await page.goto('/feed');
  await waitForApp(page);
  await expect(
    page.getByRole('article', { name: /Beitrag von Anna/ }).getByText('Highlight · Abendansitz'),
  ).toBeVisible();

  // eigenen Fang dieser Session als Highlight teilen
  await page.evaluate(async (sid) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('fangpunkt');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const now = new Date().toISOString();
    const tx = db.transaction('catches', 'readwrite');
    tx.objectStore('catches').put({
      id: 'grp-fang',
      createdAt: now,
      updatedAt: now,
      rev: 1,
      at: now,
      tz: 'Europe/Berlin',
      outcome: 'caught',
      sessionId: sid,
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, sessionId);
  await page.goto('/profil/neu?fang=grp-fang');
  await waitForApp(page);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpeg(page));
  const pick = page.getByRole('checkbox', { name: /Als Highlight der gemeinsamen Session teilen/ });
  await expect(page.getByRole('button', { name: /^Sichtbar für/ })).toBeVisible();
  await pick.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await pick.check();
  // Sichtbarkeit wählt man bei Highlights nicht
  await expect(page.getByRole('button', { name: /^Sichtbar für/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Posten' }).click();
  await expect
    .poll(() => [...calls.posts.values()].map((p) => (p as { group_session_id?: string }).group_session_id))
    .toEqual(['g-anna']);
  expect([...calls.posts.values()][0]?.visibility).toBe('friends');
  expect(errors).toEqual([]);
});

test('REV-5: Rückblick einer gemeinsamen Session – Vergleich aus geteilten Kennzahlen, nichts außer Zahlen geht hoch', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], []);
  calls.group.sessions.push({
    id: 'g-anna',
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title: 'Abendansitz',
    water_name: null,
    started_at: '2026-11-06T16:00:00Z',
    ended_at: null,
    my_status: 'invited',
    joined_count: 1,
  });
  calls.group.members.set('g-anna', [
    { user_id: 'u-anna', username: 'anna', display_name: 'Anna', status: 'joined', is_host: true },
    { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'invited', is_host: false },
  ]);
  calls.group.stats.set('g-anna', [
    {
      user_id: 'u-anna',
      caught: 1,
      bites: 3,
      entries: 3,
      longest_cm: 48,
      longest_species: 'zander',
      active_ms: 5_400_000,
      distance_m: 3100,
    },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/fangbuch/sessions');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Zusagen' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Abendansitz' })).toBeVisible();
  const sessionId = new URL(page.url()).pathname.split('/').pop() ?? '';
  calls.group.members.get('g-anna')?.forEach((m) => {
    if (m.user_id === 'u-1') m.status = 'joined';
  });

  // ein Fang mit Länge und die Session beenden (direkt in der Datenbank)
  await page.evaluate(async (sid) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('fangpunkt');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const now = new Date();
    const tx = db.transaction(['catches', 'sessions'], 'readwrite');
    tx.objectStore('catches').put({
      id: 'rev5-fang',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      rev: 1,
      at: now.toISOString(),
      tz: 'Europe/Berlin',
      outcome: 'caught',
      speciesId: 'pike',
      speciesCertainty: 'certain',
      lengthCm: 62,
      sessionId: sid,
    });
    const sessions = tx.objectStore('sessions');
    const get = sessions.get(sid);
    get.onsuccess = () => {
      const s = get.result;
      sessions.put({ ...s, endAt: new Date(now.getTime() + 60_000).toISOString() });
    };
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, sessionId);

  await page.goto(`/fangbuch/sessions/${sessionId}/rueckblick`);
  await waitForApp(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Gemeinsame Session' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Highlights im Vergleich' })).toBeVisible();
  const vs = dialog.getByRole('list', { name: 'Highlights im Vergleich' });
  const anna = vs.getByRole('listitem').filter({ hasText: 'Anna' });
  const du = vs.getByRole('listitem').filter({ hasText: 'Du' });
  await expect(anna).toContainText('Zander 48 cm');
  await expect(anna).toContainText('3');
  await expect(du).toContainText('Hecht 62 cm');
  // Titel „Größter Fisch“ als Zeilenname in beiden, als Abzeichen nur beim Vorsprung (Kevin)
  await expect(vs.getByText('Größter Fisch', { exact: true })).toHaveCount(3);
  await expect(dialog.getByRole('heading', { name: 'Session-Highlights' })).toHaveCount(0);
  await expect(dialog.getByRole('heading', { name: 'Session gesamt' })).toBeVisible();
  await expect(dialog).toContainText('Session gestartet – Anna und Kevin sind am Wasser');

  // gleiche Zeilen stehen in beiden Karten auf gleicher Höhe (kein Versatz durch das Abzeichen)
  const ys = await vs
    .getByText('Fänge insgesamt')
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ys).size).toBe(1);
  // hochgeladen wurden nur Zahlen – keine Orte, Routen oder Texte
  expect(calls.group.statUploads).toHaveLength(1);
  const sent = calls.group.statUploads[0]?.stats ?? {};
  expect(Object.keys(sent).sort()).toEqual([
    'active_ms',
    'bites',
    'caught',
    'distance_m',
    'entries',
    'longest_cm',
    'longest_species',
  ]);
  expect(sent).toMatchObject({ caught: 1, bites: 1, entries: 1, longest_cm: 62, longest_species: 'pike' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('TRIP-1: Termin mit Einladung – Start wartet auf die Bestätigung, dann startet die Session', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/wetter/kalender');
  await waitForApp(page);

  // Termin mit Anna anlegen → Einladung geht raus
  await page.getByRole('button', { name: 'Termin eintragen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Neuer Angeltermin' });
  await sheet.getByLabel('Titel (optional)').fill('Abendansitz');
  await sheet.getByRole('checkbox', { name: 'Anna' }).check();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => calls.group.tripInvites.length).toBe(1);
  expect(calls.group.tripInvites[0]?.users).toEqual(['u-anna']);
  const card = page.getByRole('listitem').filter({ hasText: 'Abendansitz' }).first();
  await expect(card).toContainText('Eingeladen: Anna');

  // Start: die Session beginnt noch nicht
  await card.getByRole('button', { name: /Session starten/ }).click();
  const wait = page.getByRole('dialog', { name: 'Session startet' });
  await expect(wait).toContainText('Warte auf Anna');
  expect(calls.group.tripStarts).toHaveLength(1);
  expect(calls.group.tripStarts[0]?.users).toEqual(['u-anna']);
  const sessionCount = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const r = indexedDB.open('fangpunkt');
          r.onsuccess = () => {
            const q = r.result.transaction('sessions').objectStore('sessions').count();
            q.onsuccess = () => resolve(q.result);
            q.onerror = () => reject(q.error);
          };
          r.onerror = () => reject(r.error);
        }),
    );
  expect(await sessionCount()).toBe(0);
  // kurz nach dem Start gibt es noch kein „Ohne Anna starten“
  await expect(wait.getByRole('button', { name: /Ohne Anna starten/ })).toHaveCount(0);
  await expect(wait.getByRole('button', { name: 'Abbrechen' })).toBeVisible();

  // Anna bestätigt → die Session startet
  const members = calls.group.members.get('g-trip-1');
  members?.forEach((m) => {
    if (m.user_id === 'u-anna') m.status = 'joined';
  });
  await expect(page.getByRole('heading', { level: 2, name: 'Abendansitz' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('dialog', { name: 'Session startet' })).toHaveCount(0);
  expect(await sessionCount()).toBe(1);
  expect(errors).toEqual([]);
});

test('TRIP-2: Ohne Bestätigung – „Ohne Anna starten“ nach 2 Minuten, Abbrechen jederzeit', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  const members = [
    { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'joined', is_host: true },
    { user_id: 'u-anna', username: 'anna', display_name: 'Anna', status: 'invited', is_host: false },
  ];
  calls.group.members.set('g-w1', members);
  calls.group.members.set('g-w2', members);
  calls.group.sessions.push({ id: 'g-w1', host_id: 'u-1', title: 'Morgens', my_status: 'joined' });
  calls.group.sessions.push({ id: 'g-w2', host_id: 'u-1', title: 'Abends', my_status: 'joined' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  // frisch gestartet: Abbrechen beendet die gemeinsame Session, es gibt keine eigene
  await page.evaluate(() =>
    localStorage.setItem(
      'fangpunkt.tripStart',
      JSON.stringify({ groupId: 'g-w1', title: 'Morgens', names: ['Anna'], since: Date.now() }),
    ),
  );
  await page.goto('/');
  await waitForApp(page);
  const wait = page.getByRole('dialog', { name: 'Session startet' });
  await expect(wait).toContainText('Warte auf Anna');
  await expect(wait.getByRole('button', { name: /Ohne Anna starten/ })).toHaveCount(0);
  await wait.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(wait).toHaveCount(0);
  await expect.poll(() => calls.group.ended).toContain('g-w1');
  expect(await page.evaluate(() => localStorage.getItem('fangpunkt.tripStart'))).toBeNull();

  // seit 3 Minuten ohne Antwort: „Ohne Anna starten“ → Session startet, Anna kann später noch zusagen
  await page.evaluate(() =>
    localStorage.setItem(
      'fangpunkt.tripStart',
      JSON.stringify({ groupId: 'g-w2', title: 'Abends', names: ['Anna'], since: Date.now() - 180_000 }),
    ),
  );
  await page.goto('/');
  await waitForApp(page);
  await page
    .getByRole('dialog', { name: 'Session startet' })
    .getByRole('button', { name: 'Ohne Anna starten' })
    .click();
  await expect(page.getByRole('heading', { level: 2, name: 'Abends' })).toBeVisible();
  expect(calls.group.ended).not.toContain('g-w2');
  expect(errors).toEqual([]);
});

test('TRIP-3: Eingeladene sehen das Fenster überall – außer beim Beitrag-Erstellen; Bestätigen startet die Session', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.group.sessions.push({
    id: 'g-anna',
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title: 'Abendansitz',
    water_name: null,
    started_at: '2026-11-11T16:00:00Z',
    ended_at: null,
    my_status: 'invited',
    joined_count: 1,
  });
  calls.group.members.set('g-anna', [
    { user_id: 'u-anna', username: 'anna', display_name: 'Anna', status: 'joined', is_host: true },
    { user_id: 'u-1', username: 'kevin', display_name: 'Kevin', status: 'invited', is_host: false },
  ]);
  calls.group.startRequests.push({
    id: 'g-anna',
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title: 'Abendansitz',
    water_name: null,
    started_at: new Date().toISOString(),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  // beim Beitrag-Erstellen: kein Fenster
  await page.goto('/profil/neu');
  await waitForApp(page);
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog', { name: 'Session starten?' })).toHaveCount(0);

  // in einem anderen Bereich (Mehr) erscheint es
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }).click();
  const prompt = page.getByRole('dialog', { name: 'Session starten?' });
  await expect(prompt).toContainText('Anna möchte „Abendansitz“ jetzt starten.');
  await animationsDone(prompt);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await prompt.getByRole('button', { name: 'Dabei sein' }).click();
  await expect.poll(() => calls.group.responses).toEqual([{ session: 'g-anna', accept: true }]);
  await expect(page.getByRole('heading', { level: 2, name: 'Abendansitz' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Session starten?' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('TRIP-4: Eingeladener sagt zu (Termin im eigenen Kalender) und ab (nichts bleibt)', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  const row = (id: string, title: string) => ({
    trip_id: id,
    host_id: 'u-anna',
    host_username: 'anna',
    host_display_name: 'Anna',
    title,
    water_name: 'De Wittsee',
    trip_date: '2099-05-17',
    from_time: '17:00',
    to_time: '21:00',
    tz: 'Europe/Berlin',
    status: 'invited',
  });
  calls.group.myTripInvites.push(
    row('11111111-1111-4111-8111-111111111111', 'Abendansitz'),
    row('22222222-2222-4222-8222-222222222222', 'Nachtangeln'),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/wetter/kalender');
  await waitForApp(page);

  const section = page.getByRole('region', { name: 'Einladungen' });
  await expect(section).toContainText('Abendansitz');
  await expect(section).toContainText('Nachtangeln');
  await expect(section.getByText('Von Anna eingeladen').first()).toBeVisible();
  await animationsDone(section);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // zusagen → Antwort geht raus, der Termin steht im eigenen Kalender, die Einladung verschwindet
  const first = section
    .locator('div')
    .filter({ hasText: 'Abendansitz' })
    .filter({ has: page.getByRole('button', { name: 'Zusagen' }) })
    .last();
  await first.getByRole('button', { name: 'Zusagen' }).click();
  await expect
    .poll(() => calls.group.tripResponses)
    .toEqual([{ trip: '11111111-1111-4111-8111-111111111111', accept: true }]);
  await expect(section).not.toContainText('Abendansitz');
  const mine = page.getByRole('listitem').filter({ hasText: 'Abendansitz' }).first();
  await expect(mine).toContainText('Von Anna eingeladen');
  // der übernommene Termin kennt nur Titel, Gewässername, Tag und Zeit – keine Position
  const stored = await page.evaluate(
    () =>
      new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
        const r = indexedDB.open('fangpunkt');
        r.onsuccess = () => {
          const q = r.result
            .transaction('trips')
            .objectStore('trips')
            .get('11111111-1111-4111-8111-111111111111');
          q.onsuccess = () => resolve(q.result as Record<string, unknown> | undefined);
          q.onerror = () => reject(q.error);
        };
        r.onerror = () => reject(r.error);
      }),
  );
  expect(stored).toMatchObject({
    date: '2099-05-17',
    from: '17:00',
    to: '21:00',
    waterSnapshot: { name: 'De Wittsee' },
  });
  expect((stored?.waterSnapshot as Record<string, unknown>).centroid).toBeUndefined();

  // absagen → kein Termin
  await section.getByRole('button', { name: 'Ablehnen' }).click();
  await expect.poll(() => calls.group.tripResponses.map((r) => r.accept)).toEqual([true, false]);
  await expect(page.getByRole('listitem').filter({ hasText: 'Nachtangeln' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Einladungen' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('TRIP-5: Ersteller sieht die Antworten; Löschen zieht die Einladungen zurück', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/wetter/kalender');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Termin eintragen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Neuer Angeltermin' });
  await sheet.getByLabel('Titel (optional)').fill('Morgenrunde');
  await sheet.getByRole('checkbox', { name: 'Anna' }).check();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => calls.group.tripInvites.length).toBe(1);
  // die Einladung trägt Titel und Tag, aber keine Position
  expect(calls.group.tripInvites[0]).toMatchObject({ title: 'Morgenrunde', users: ['u-anna'] });
  const tripId = calls.group.tripInvites[0]?.trip ?? '';
  const card = page.getByRole('listitem').filter({ hasText: 'Morgenrunde' }).first();
  await expect(card).toContainText('Eingeladen: Anna');
  await expect(card).not.toContainText('zugesagt');

  // Anna sagt zu → nach dem Neuladen steht es am Termin
  calls.group.tripStatuses.push({ trip_id: tripId, user_id: 'u-anna', status: 'accepted' });
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('listitem').filter({ hasText: 'Morgenrunde' }).first()).toContainText(
    'Eingeladen: Anna (zugesagt)',
  );

  // Termin löschen → Einladungen werden zurückgezogen
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Morgenrunde' })
    .first()
    .getByRole('button', { name: /Löschen/ })
    .click();
  await expect.poll(() => calls.group.tripCancels).toEqual([tripId]);
  expect(errors).toEqual([]);
});

test('PRIVSET-1: Privatsphäre unter Mehr → Konto – Privates Konto und Sichtbarkeit der Erfolge an einem Ort', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], []);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/mehr/konto');
  await waitForApp(page);
  await page.getByRole('link', { name: /Privatsphäre/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privatsphäre' })).toBeVisible();

  // Privates Konto: Standard an, ausschalten wird sofort gespeichert
  const box = page.getByRole('checkbox', { name: 'Privates Konto' });
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('checkbox', { name: 'Privates Konto' })).not.toBeChecked();

  // Erfolge: Standard Follower, „Niemand“ wird gespeichert
  const choice = page.getByRole('group', { name: 'Wer sieht deine Erfolge?' });
  await expect(choice.getByRole('radio', { name: 'Follower' })).toBeChecked();
  await choice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await choice.getByRole('radio', { name: 'Niemand' }).click();
  await expect.poll(() => calls.people.achVisibility).toBe('private');

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await animationsDone(page.locator('body'));
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }

  // ohne Anmeldung: Hinweis statt Schalter
  await page.evaluate(() => localStorage.clear());
  await page.goto('/mehr/konto/privatsphaere');
  await waitForApp(page);
  await expect(page.getByText('Melde dich an, um deine Privatsphäre-Einstellungen zu ändern.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('SAVE-1: Beitrag speichern – Lesezeichen im Feed, Liste „Gespeichert“ im Profil, wieder entfernen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  // leer
  await page.goto('/profil/gespeichert');
  await waitForApp(page);
  await expect(page.getByText('Noch nichts gespeichert')).toBeVisible();

  await page.goto('/feed');
  await waitForApp(page);
  const card = page.getByRole('article', { name: /Beitrag von Anna/ });
  const save = card.getByRole('button', { name: 'Speichern' });
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  await save.click();
  await expect(card.getByRole('button', { name: 'Gespeichert' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => [...calls.saves]).toEqual(['post-anna-1']);

  await page
    .getByRole('navigation', { name: 'Hauptnavigation' })
    .getByRole('link', { name: 'Profil' })
    .click();
  await page.getByRole('button', { name: 'Gespeichert' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gespeichert' })).toBeVisible();
  const savedCard = page.getByRole('article', { name: /Beitrag von Anna/ });
  await expect(savedCard.getByText('Zander am Abend')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await savedCard.getByRole('button', { name: 'Gespeichert' }).click();
  await expect(savedCard.getByRole('button', { name: 'Speichern' })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => calls.saves.length).toBe(0);
  expect(errors).toEqual([]);
});

test('SOC-1: Nutzer suchen, Profil mit Follower/Gefolgt, Angaben, Highlights und Beiträgen; Fremde ohne Angaben, Folgen als Anfrage', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(
    page,
    [],
    [],
    [
      feedRow({}),
      feedRow({
        id: '33333333-3333-4333-8333-333333333333',
        caption: 'Hecht im Schilf',
        created_at: '2026-11-05T18:00:00+00:00',
      }),
    ],
  );
  calls.people.profiles.set('anna', {
    user_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna Hecht',
    badges: ['founder'],
    relation: 'following',
    follows_me: true,
    is_private: true,
    follower_count: 4,
    following_count: 7,
    bio: 'Raubfisch am Rhein',
    target_species: ['pike', 'zander'],
    methods: ['spinning'],
    region: 'NW',
    highlight_post_ids: ['33333333-3333-4333-8333-333333333333'],
  });
  calls.people.profiles.set('fremd', {
    user_id: 'u-fremd',
    username: 'fremd',
    display_name: 'Fremder Angler',
    badges: [],
    relation: 'none',
    is_private: true,
    follower_count: 0,
    following_count: 0,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/freunde');
  await waitForApp(page);

  // Suche ab 3 Zeichen
  const field = page.getByRole('searchbox', { name: 'Nutzer suchen' });
  await field.fill('an');
  await expect(page.getByRole('heading', { name: 'Treffer' })).toHaveCount(0);
  await field.fill('angler');
  const hits = page.getByRole('list', { name: 'Treffer' });
  await expect(hits.getByRole('link', { name: 'Profil von Fremder Angler ansehen' })).toBeVisible();
  await field.fill('anna');
  await expect(hits.getByText('@anna · Gefolgt · Folgt dir')).toBeVisible();
  await expect(hits.getByRole('button', { name: 'Folgen' })).toHaveCount(0);
  expect(calls.people.searches).toEqual(['angler', 'anna']);

  // Profil eines Freundes
  await hits.getByRole('link', { name: 'Profil von Anna Hecht ansehen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Anna Hecht' })).toBeVisible();
  await expect(page.getByText('Raubfisch am Rhein')).toBeVisible();
  const facts = page.locator('dl');
  await expect(facts).toContainText('Hecht · Zander');
  await expect(facts).toContainText('Spinnfischen');
  await expect(facts).toContainText('Nordrhein-Westfalen');
  // aufgebaut wie das eigene Profil: Zahlen, Highlights und Beiträge als Kacheln (Wunsch Nutzer 2026-11-10)
  await expect(page.getByText('2Beiträge', { exact: false })).toBeVisible();
  await expect(page.getByText('4Follower', { exact: false })).toBeVisible();
  await expect(page.getByText('7Gefolgt', { exact: false })).toBeVisible();
  await expect(page.getByText('Folgt dir', { exact: true })).toBeVisible();
  // Beiträge · Follower · Gefolgt stehen nebeneinander, „Folgt dir“ darunter (Wunsch Nutzer 2026-11-11)
  const tops = await Promise.all(
    ['Beiträge', 'Follower', 'Gefolgt', 'Folgt dir'].map(async (label) =>
      Math.round(
        (await page.getByRole('region', { name: 'Profil' }).getByText(label, { exact: true }).boundingBox())
          ?.y ?? -1,
      ),
    ),
  );
  expect(tops[1]).toBe(tops[0]);
  expect(tops[2]).toBe(tops[0]);
  expect(tops[3]).toBeGreaterThan(tops[0] ?? 0);
  const highlights = page.getByRole('region', { name: 'Highlights' });
  await expect(highlights.getByRole('link')).toHaveCount(1);
  await expect(highlights.getByRole('link', { name: /Hecht im Schilf/ })).toBeVisible();
  const grid = page.getByRole('list', { name: 'Beiträge' });
  await expect(grid.getByRole('link')).toHaveCount(2);
  await expect(grid.getByRole('link', { name: 'Beitrag 1: Zander am Abend' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }

  // Kachel antippen: Beiträge ab dieser Stelle zum Durchscrollen, darunter die älteren
  await grid.getByRole('link', { name: 'Beitrag 1: Zander am Abend' }).click();
  await expect(page).toHaveURL(/\/profil\/nutzer\/anna\/beitraege\?ab=/);
  await expect(page.getByRole('heading', { level: 1, name: 'Beiträge' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('article').first()).toContainText('Zander am Abend');
  await page.goBack();
  await grid.getByRole('link', { name: 'Beitrag 2: Hecht im Schilf' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('Hecht im Schilf');

  // Fremder (privat): keine Angaben, Folgen wird zur Anfrage
  await page.goto('/profil/nutzer/fremd');
  await expect(page.getByRole('heading', { level: 1, name: 'Fremder Angler' })).toBeVisible();
  await expect(page.getByText('Privates Konto – folge @fremd', { exact: false })).toBeVisible();
  await expect(page.locator('dl')).toHaveCount(0);
  await page.getByRole('button', { name: 'Folgen', exact: true }).click();
  await expect(page.getByText('Anfrage an @fremd gesendet – @fremd muss sie bestätigen.')).toBeVisible();
  // kurzer Knopf „Angefragt“; Zurückziehen im Blatt
  await page.getByRole('button', { name: 'Angefragt', exact: true }).click();
  const withdraw = page.getByRole('dialog', { name: 'Anfrage an @fremd' });
  await expect(withdraw.getByRole('button', { name: 'Anfrage zurückziehen' })).toBeVisible();
  await withdraw.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByRole('button', { name: 'Angefragt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Angefragt', exact: true }).click();
  await page.getByRole('dialog', { name: 'Anfrage an @fremd' }).getByRole('button', { name: 'Anfrage zurückziehen' }).click();
  await expect(page.getByRole('button', { name: 'Folgen', exact: true })).toBeVisible();

  // unbekannt
  await page.goto('/profil/nutzer/niemand');
  await expect(page.getByText('Dieses Profil gibt es nicht', { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});

test('SOC-2: eigene Angaben gehen angemeldet genau einmal an den Server', async ({ page }) => {
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/bearbeiten');
  await page.getByLabel('Name', { exact: true }).fill('Kevin');
  await page.getByLabel('Über dich').fill('Am liebsten früh am Morgen');
  await page.getByLabel('Fischart hinzufügen').selectOption({ label: 'Hecht' });
  await page.getByLabel('Region').selectOption({ label: 'Nordrhein-Westfalen' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page).toHaveURL(/\/profil$/);
  await expect
    .poll(() => calls.people.extras.at(-1))
    .toEqual({
      new_bio: 'Am liebsten früh am Morgen',
      species: ['pike'],
      new_methods: [],
      new_region: 'NW',
      highlights: [],
    });
  const sent = calls.people.extras.length;
  await page.reload();
  await waitForApp(page);
  await page.waitForTimeout(500);
  expect(calls.people.extras.length).toBe(sent);
});

test('SOC-3: Erfolge – Stufen gehen einmal an den Server, Sichtbarkeit wählbar, im Profil anderer nur wenn freigegeben', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.people.profiles.set('anna', {
    user_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna Hecht',
    badges: [],
    relation: 'following',
    follower_count: 1,
    following_count: 1,
  });
  calls.people.profiles.set('fremd', {
    user_id: 'u-fremd',
    username: 'fremd',
    display_name: 'Fremder Angler',
    badges: [],
    relation: 'none',
  });
  calls.people.achievements.set('u-anna', [
    { visible: true, key: 'first', unlocked_at: '2026-10-01T10:00:00+00:00' },
    { visible: true, key: 'pike:silver', unlocked_at: '2026-10-20T10:00:00+00:00' },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  // ein Fang, älter als ein Tag → „Erster Fang“ wird erreicht und hochgeladen (nur Stufe und Datum)
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('fangpunkt');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const created = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const tx = db.transaction('catches', 'readwrite');
    tx.objectStore('catches').put({
      id: 'erf-soc3',
      createdAt: created,
      updatedAt: created,
      rev: 1,
      at: created,
      tz: 'Europe/Berlin',
      outcome: 'caught',
      speciesId: 'perch',
      speciesCertainty: 'certain',
    });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  });
  await page.goto('/profil/erfolge');
  await waitForApp(page);
  await expect.poll(() => calls.people.achUploads.length).toBe(1);
  expect(Object.keys(calls.people.achUploads[0] ?? {})).toEqual(['first']);
  await page.reload();
  await waitForApp(page);
  await page.waitForTimeout(500);
  expect(calls.people.achUploads.length).toBe(1);

  // Sichtbarkeit: Standard Freunde, „Niemand“ wird sofort gespeichert
  const choice = page.getByRole('group', { name: 'Wer sieht deine Erfolge?' });
  await expect(choice.getByRole('radio', { name: 'Follower' })).toBeChecked();
  // ganz unten auf der Seite: erst in die Mitte holen, sonst liegt die schwebende Leiste darüber
  await choice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await choice.getByRole('radio', { name: 'Niemand' }).click();
  await expect(choice.getByRole('radio', { name: 'Niemand' })).toBeChecked();
  await expect.poll(() => calls.people.achVisibility).toBe('private');
  await expect(page.getByText('Nur du siehst deine Erfolge.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Profil anderer: Erfolge nur, wenn freigegeben
  await page.goto('/profil/nutzer/anna');
  await waitForApp(page);
  const card = page.getByRole('region', { name: /^Erfolge/ });
  await expect(card).toContainText('2 von 22 Stufen');
  await expect(card.getByRole('img', { name: 'Hecht: Silber' })).toBeVisible();
  await animationsDone(page.locator('body'));
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.goto('/profil/nutzer/fremd');
  await expect(page.getByRole('heading', { level: 1, name: 'Fremder Angler' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('region', { name: /^Erfolge/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('SHR-2: Profil teilen – Link mit Nutzernamen ans Teilen-Menü, ohne Teilen-Funktion in die Zwischenablage', async ({
  page,
  context,
}) => {
  const errors = collectErrors(page);
  await fakeSupabase(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __shared?: unknown };
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (d: { title: string; text: string; url?: string }) => {
        w.__shared = d;
        return Promise.resolve();
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Profil teilen' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __shared?: unknown }).__shared))
    .toEqual({
      title: 'Mein Fangpunkt-Profil',
      text: 'Kevin (@kevin) auf Fangpunkt – folg mir!',
      url: 'https://fangpunkt.com/profil/?u=kevin',
    });

  // Computer ohne Teilen-Menü: Link landet in der Zwischenablage
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }),
  );
  await page.getByRole('button', { name: 'Profil teilen' }).click();
  await expect(page.getByText('Link zu deinem Profil kopiert.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    'https://fangpunkt.com/profil/?u=kevin',
  );
  expect(errors).toEqual([]);
});

// ---- Mitteilungen im Feed (Wunsch Nutzer 2026-11-11) ----
const notif = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'like',
  actor_id: 'u-bert',
  actor_username: 'bert',
  actor_display_name: 'Bert',
  ref: '11111111-1111-4111-8111-111111111111',
  excerpt: null,
  created_at: '2026-11-11T10:00:00+00:00',
  is_read: false,
  post_author_username: 'kevin',
  post_created_at: '2026-11-01T10:00:00+00:00',
  post_is_mine: true,
  ...over,
});

test('NOTIF-1: Fisch im Feed zeigt die Zahl, die Liste nennt Name und Ereignis, Antippen führt zum Ziel', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.group.notifications.push(
    notif('n1'),
    notif('n2', {
      kind: 'comment',
      actor_username: 'carl',
      excerpt: 'Toller Fisch!',
      created_at: '2026-11-11T09:00:00+00:00',
    }),
    notif('n3', {
      kind: 'trip_invite',
      actor_username: 'anna',
      actor_display_name: 'Anna',
      ref: '22222222-2222-4222-8222-222222222222',
      excerpt: 'Abendansitz',
      created_at: '2026-11-11T08:00:00+00:00',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
      invite_status: 'invited',
      trip_title: 'Abendansitz',
      trip_water_name: 'De Wittsee',
      trip_date: '2099-05-17',
      trip_from: '17:00',
      trip_to: '21:00',
      trip_tz: 'Europe/Berlin',
    }),
    notif('n4', {
      kind: 'new_follower',
      actor_username: 'dora',
      ref: null,
      is_read: true,
      created_at: '2026-11-05T08:00:00+00:00',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  // roter Punkt am Feed in der Leiste, solange es Ungelesenes gibt
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(nav.getByRole('img', { name: 'Neue Mitteilungen' })).toBeVisible();
  await nav.getByRole('link', { name: 'Feed' }).click();

  const fish = page.getByRole('link', { name: 'Mitteilungen, 3 neu' });
  await expect(fish).toBeVisible();
  await expect(fish).toContainText('3');
  await fish.click();

  const screen = page.getByTestId('notifications');
  await expect(screen.getByRole('heading', { level: 1, name: 'Mitteilungen' })).toBeVisible();
  await expect(screen.getByText('bert gefällt dein Beitrag.')).toBeVisible();
  await expect(screen.getByText('carl hat kommentiert: Toller Fisch!')).toBeVisible();
  await expect(screen.getByRole('region', { name: 'Einladung von Anna' })).toContainText('Abendansitz');
  await expect(screen.getByText('dora folgt dir jetzt.')).toBeVisible();
  await expect(screen.getByRole('heading', { level: 2, name: 'Neu' })).toBeVisible();
  await expect(screen.getByRole('heading', { level: 2, name: 'Früher' })).toBeVisible();
  // Ungelesene tragen die Marke, gelesene nicht
  await expect(screen.getByRole('img', { name: 'Ungelesen' })).toHaveCount(2);
  // Beim Öffnen gelesen markiert
  await expect.poll(() => calls.group.notificationsRead).toBeGreaterThan(0);
  // nach dem Lesen ist der Punkt weg
  await expect(nav.getByRole('img', { name: 'Neue Mitteilungen' })).toHaveCount(0);

  // Barrierefreiheit in beiden Farbschemata
  await animationsDone(screen);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // Gefällt mir am eigenen Beitrag → Beitragsseite
  await screen.getByRole('link', { name: /bert gefällt dein Beitrag/ }).click();
  await expect(page).toHaveURL(/\/profil\/beitrag\/11111111-1111-4111-8111-111111111111$/);
  await page.goBack();
  // Einladung → Angelkalender
  await page.getByTestId('notifications').getByRole('link', { name: 'Einladung von Anna öffnen' }).click();
  await expect(page).toHaveURL(/\/wetter\/kalender$/);
  expect(errors).toEqual([]);
});

test('NOTIF-2: ab 10 steht „9+“, Wischen nach rechts schließt das Fenster, danach keine Zahl mehr', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  for (let i = 0; i < 12; i += 1)
    calls.group.notifications.push(
      notif(`n${i}`, { created_at: `2026-11-11T10:${String(59 - i).padStart(2, '0')}:00+00:00` }),
    );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();

  const fish = page.getByRole('link', { name: /^Mitteilungen, 12 neu$/ });
  await expect(fish).toBeVisible();
  await expect(fish).toContainText('9+');
  await expect(fish).not.toContainText('12');
  await fish.click();

  const screen = page.getByTestId('notifications');
  await expect(screen.getByRole('heading', { level: 1, name: 'Mitteilungen' })).toBeVisible();
  await animationsDone(screen);
  // Wischen von links nach rechts (Touch) schließt
  await screen.evaluate((el) => {
    const fire = (type: string, x: number) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerType: 'touch',
          pointerId: 7,
          clientX: x,
          clientY: 300,
        }),
      );
    fire('pointerdown', 20);
    fire('pointermove', 80);
    fire('pointermove', 220);
    fire('pointerup', 260);
  });
  await expect(page).toHaveURL(/\/feed$/);
  await expect(page.getByTestId('notifications')).toHaveCount(0);
  // Alles gelesen: der Fisch trägt keine Zahl mehr
  await expect(page.getByRole('link', { name: 'Mitteilungen', exact: true })).toBeVisible();

  // Escape schließt ebenfalls
  await page.getByRole('link', { name: 'Mitteilungen', exact: true }).click();
  await expect(page.getByTestId('notifications')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/feed$/);
  expect(errors).toEqual([]);
});

test('NOTIF-3: Einladungen als Visitenkarte – Termin und Session mit Annehmen/Ablehnen, Antippen öffnet den Kalender', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.group.notifications.push(
    notif('t1', {
      kind: 'trip_invite',
      actor_id: 'u-anna',
      actor_username: 'anna',
      actor_display_name: 'Anna',
      ref: '22222222-2222-4222-8222-222222222222',
      excerpt: 'Abendansitz',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
      invite_status: 'invited',
      trip_title: 'Abendansitz',
      trip_water_name: 'De Wittsee',
      trip_date: '2099-05-17',
      trip_from: '17:00',
      trip_to: '21:00',
      trip_tz: 'Europe/Berlin',
    }),
    notif('s1', {
      kind: 'trip_start',
      actor_id: 'u-bert',
      actor_username: 'bert',
      actor_display_name: 'Bert',
      ref: 'g-9',
      excerpt: 'De Wittsee',
      created_at: '2026-11-11T09:00:00+00:00',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
      invite_status: 'invited',
      session_title: 'De Wittsee',
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed/mitteilungen');
  await waitForApp(page);

  const termin = page.getByRole('region', { name: 'Einladung von Anna' });
  await expect(termin).toContainText('@anna');
  await expect(termin).toContainText('Zum Angeltermin eingeladen');
  await expect(termin).toContainText('Abendansitz');
  await expect(termin).toContainText('17:00');
  await expect(termin).toContainText('De Wittsee');
  const session = page.getByRole('region', { name: 'Einladung von Bert' });
  await expect(session).toContainText('Zur Session eingeladen');
  await expect(session.getByRole('button', { name: 'Annehmen' })).toBeVisible();
  await expect(session.getByRole('button', { name: 'Ablehnen' })).toBeVisible();

  await animationsDone(termin);
  // Barrierefreiheit in beiden Farbschemata
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' || ')}`),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // Termin annehmen: Zusage geht raus, der Termin steht im eigenen Kalender
  await termin.getByRole('button', { name: 'Annehmen' }).click();
  await expect(termin).toContainText('Zugesagt');
  await expect(termin.getByRole('button', { name: 'Annehmen' })).toHaveCount(0);
  expect(calls.group.tripResponses).toContainEqual({
    trip: '22222222-2222-4222-8222-222222222222',
    accept: true,
  });

  // Session ablehnen
  await session.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(session).toContainText('Abgelehnt');

  // Freie Stelle der Karte → Angelkalender
  await termin.getByRole('link', { name: 'Einladung von Anna öffnen' }).click({ position: { x: 20, y: 20 } });
  await expect(page).toHaveURL(/\/wetter\/kalender$/);
  await expect(page.getByRole('listitem').filter({ hasText: 'Abendansitz' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('NOTIF-4: Alle löschen lässt offene Einladungen stehen, Wischen löscht nur die gewählte Zeile', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.group.notifications.push(
    notif('o1', {
      kind: 'trip_start',
      actor_username: 'bert',
      ref: 'g-9',
      excerpt: 'De Wittsee',
      invite_status: 'invited',
      session_title: 'De Wittsee',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
      created_at: '2026-11-11T12:00:00+00:00',
    }),
    notif('l1', { actor_username: 'carl', created_at: '2026-11-11T11:00:00+00:00' }),
    notif('l2', { actor_username: 'dora', created_at: '2026-11-11T10:00:00+00:00' }),
    notif('l3', {
      kind: 'new_follower',
      actor_username: 'emil',
      ref: null,
      created_at: '2026-11-11T09:00:00+00:00',
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed/mitteilungen');
  await waitForApp(page);
  const screen = page.getByTestId('notifications');
  await expect(screen.getByText('carl gefällt dein Beitrag.')).toBeVisible();

  // Wischen von rechts nach links auf „carl“: weit genug löscht nur diese Zeile
  await screen.getByText('carl gefällt dein Beitrag.').evaluate((el) => {
    const front = el.closest('[class*="swipeFront"]') as HTMLElement;
    const fire = (type: string, x: number) =>
      front.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerType: 'touch',
          pointerId: 5,
          clientX: x,
          clientY: 300,
        }),
      );
    fire('pointerdown', 360);
    fire('pointermove', 300);
    fire('pointermove', 100);
    fire('pointerup', 40);
  });
  await expect(screen.getByText('carl gefällt dein Beitrag.')).toHaveCount(0);
  await expect.poll(() => calls.group.notificationDeletes).toEqual(['l1']);
  await expect(screen.getByText('dora gefällt dein Beitrag.')).toBeVisible();
  await expect(page).toHaveURL(/\/feed\/mitteilungen$/);

  // Tastatur/Screenreader: „Löschen“-Knopf der Zeile
  const doraDelete = screen.getByRole('button', { name: 'Mitteilung von dora löschen' });
  await doraDelete.focus();
  await page.keyboard.press('Enter');
  await expect(screen.getByText('dora gefällt dein Beitrag.')).toHaveCount(0);
  await expect.poll(() => calls.group.notificationDeletes).toEqual(['l1', 'l2']);

  // Alle löschen: erst nachfragen, offene Einladung bleibt
  await screen.getByRole('button', { name: 'Alle löschen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Alle Mitteilungen löschen?' });
  await expect(sheet).toContainText('Offene Einladungen bleiben');
  await sheet.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(screen.getByText('emil folgt dir jetzt.')).toBeVisible();
  expect(calls.group.notificationClears).toBe(0);
  await screen.getByRole('button', { name: 'Alle löschen' }).click();
  await page
    .getByRole('dialog', { name: 'Alle Mitteilungen löschen?' })
    .getByRole('button', { name: 'Alle löschen' })
    .click();
  await expect(screen.getByText('emil folgt dir jetzt.')).toHaveCount(0);
  await expect(screen.getByRole('region', { name: 'Einladung von Bert' })).toBeVisible();
  expect(calls.group.notificationClears).toBe(1);
  // Nur noch offene Einladungen: der Knopf „Alle löschen“ verschwindet
  await expect(screen.getByRole('button', { name: 'Alle löschen' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('NOTIF-5: Session-Einladung in den Mitteilungen annehmen startet die Session auf diesem Gerät', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.group.notifications.push(
    notif('s1', {
      kind: 'trip_start',
      actor_id: 'u-bert',
      actor_username: 'bert',
      actor_display_name: 'Bert',
      ref: '33333333-3333-4333-8333-333333333333',
      excerpt: 'De Wittsee',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
      invite_status: 'invited',
      session_title: 'De Wittsee',
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed/mitteilungen');
  await waitForApp(page);
  await page
    .getByRole('region', { name: 'Einladung von Bert' })
    .getByRole('button', { name: 'Annehmen' })
    .click();
  await expect(page).toHaveURL(/\/fangbuch\/sessions\/[0-9a-f-]+$/);
  expect(errors).toEqual([]);
});

test('SPOT-5: Seite „Geteilte Spots“ – Kopfkarte, leere Liste, Freund zum Anbieten wählen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fakeSupabase(page, [], [], [], []);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/spots');
  await waitForApp(page);
  await expect(page.getByRole('region', { name: 'Geteilte Spots' })).toContainText(
    'Entdecke Spots, die Freunde mit dir teilen',
  );
  await expect(page.getByRole('tab', { name: /Mit dir geteilt \(0\)/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText('Noch keine geteilten Spots')).toBeVisible();
  await page.getByRole('tab', { name: /Von dir geteilt \(0\)/ }).click();
  await expect(page.getByText('Biete einem Freund das Teilen an')).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Spot teilen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Spots teilen mit …' });
  await expect(sheet.getByText(/Alle deine Freunde sind schon verbunden/)).toBeVisible();
  expect(errors.filter((e) => !/status of 404/.test(e))).toEqual([]);
});

test('NOTIF-6: Angebot zum Teilen von Spots – Visitenkarte mit Annehmen/Ablehnen in den Mitteilungen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.group.spotLinks.push({ id: 'l-anna', status: 'pending' });
  calls.group.notifications.push(
    notif('sp1', {
      kind: 'spot_link',
      actor_id: 'u-anna',
      actor_username: 'anna',
      actor_display_name: 'Anna',
      ref: 'l-anna',
      excerpt: null,
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
      invite_status: 'invited',
    }),
    notif('sp2', {
      kind: 'spot_link_accepted',
      actor_id: 'u-bert',
      actor_username: 'bert',
      actor_display_name: 'Bert',
      ref: 'l-bert',
      created_at: '2026-11-11T09:00:00+00:00',
      post_author_username: null,
      post_created_at: null,
      post_is_mine: null,
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed/mitteilungen');
  await waitForApp(page);

  const angebot = page.getByRole('region', { name: 'Einladung von Anna' });
  await expect(angebot).toContainText('@anna');
  await expect(angebot).toContainText('Möchte Spots mit dir teilen');
  await expect(page.getByText('teilt jetzt Spots mit dir.')).toBeVisible();
  await expect(angebot.getByRole('button', { name: 'Ablehnen' })).toBeVisible();
  await animationsDone(angebot);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await angebot.getByRole('button', { name: 'Annehmen' }).click();
  await expect(angebot).toContainText('Teilt jetzt Spots mit dir');
  await expect(angebot.getByRole('button', { name: 'Annehmen' })).toHaveCount(0);
  expect(calls.group.spotLinkResponses).toEqual([{ link: 'l-anna', accept: true }]);
  expect(errors.filter((e) => !/status of 404/.test(e))).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------
// Angler entdecken (2026-11-13)
const sugRow = (n: number, extra: Record<string, unknown> = {}) => ({
  user_id: `u-s${n}`,
  username: `angler${n}`,
  display_name: `Angler ${n}`,
  badges: [],
  common_friends: 0,
  shared_water: null,
  same_region: true,
  achievement_keys: null,
  ...extra,
});
const feedRows = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    feedRow({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      caption: `Beitrag ${i + 1}`,
      photo_paths: [`u-anna/p${i + 1}/1.jpg`],
      created_at: new Date(Date.UTC(2026, 10, 6, 18, 0) - i * 3_600_000).toISOString(),
    }),
  );
/** Beiträge (Artikel) vor einem Bereich im Feed */
const articlesBefore = (el: Element) => {
  let n = 0;
  for (let e = el.previousElementSibling; e; e = e.previousElementSibling)
    if (e.tagName === 'ARTICLE') n += 1;
  return n;
};
const mainTop = (page: Page) => page.locator('#main').evaluate((el) => el.scrollTop);

test('SUG-1: Angler entdecken – Karussell nach 5 Beiträgen, zweites nach 12 weiteren, Karte, Folgen, Ausblenden', async ({
  page,
}) => {
  test.slow();
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], feedRows(20));
  calls.suggest.list.push(
    sugRow(1, {
      common_friends: 3,
      shared_water: 'De Wittsee',
      badges: ['founder'],
      achievement_keys: ['catches:gold', 'pike:silver', 'first', 'species:bronze'],
    }),
    sugRow(2, { same_region: false, shared_water: 'Rhein' }),
    ...Array.from({ length: 18 }, (_, i) => sugRow(i + 3)),
  );
  calls.people.profiles.set('angler1', {
    user_id: 'u-s1',
    username: 'angler1',
    display_name: 'Angler 1',
    is_private: false,
    relation: 'none',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  await expect(page.getByRole('article').first()).toBeVisible();

  // zwei Bereiche: nach dem 5. und nach dem 17. Beitrag (5 + 12); die Beiträge selbst bleiben in Reihenfolge
  const sections = page.getByRole('region', { name: 'Angler entdecken' });
  await expect(sections).toHaveCount(2);
  expect(await sections.nth(0).evaluate(articlesBefore)).toBe(5);
  expect(await sections.nth(1).evaluate(articlesBefore)).toBe(17);
  await expect(sections.first().getByText('Entdecke Angler, die zu dir passen.')).toBeVisible();
  // 10 Karten je Karussell, keine Person doppelt
  const first = sections.nth(0).getByRole('article');
  await expect(first).toHaveCount(10);
  await expect(sections.nth(1).getByRole('article')).toHaveCount(10);
  expect(
    await page
      .getByRole('article')
      .filter({ has: page.getByRole('button', { name: /folgen$/ }) })
      .count(),
  ).toBe(20);

  // Karte: Name mit Founder-Abzeichen, Gründe (Kontakte, Gewässer), Erfolge; ohne Freigabe eine neutrale Zeile
  const card1 = first.nth(0);
  await card1.scrollIntoViewIfNeeded();
  await expect(card1.getByRole('link', { name: 'Profil von Angler 1 öffnen' })).toHaveAttribute(
    'href',
    /\/profil\/nutzer\/angler1$/,
  );
  await expect(card1.getByRole('img', { name: /Abzeichen: Founder/ })).toBeVisible();
  await expect(card1.getByText('3 gemeinsame Freunde')).toBeVisible();
  // Gewässer und Region werden nie als Grund genannt (Wunsch Nutzer 2026-11-13)
  await expect(card1.getByText(/Angelt ebenfalls|Region/)).toHaveCount(0);
  await expect(card1.getByRole('list', { name: 'Erfolge' }).getByRole('listitem')).toHaveCount(3);
  await expect(card1.getByRole('img', { name: 'Fänge: Gold' })).toBeVisible();
  await expect(first.nth(2).getByText(/gemeinsam|Region|Angelt/)).toHaveCount(0);
  await expect(sections.nth(0).getByText(/Region|Angelt ebenfalls/)).toHaveCount(0);
  await expect(first.nth(2).getByText('Noch keine Erfolge sichtbar')).toBeVisible();
  // keine Entfernung, keine Koordinaten
  await expect(sections.first()).not.toContainText(/\d+\s?km/);

  // gleiche Größe; die nächste Karte schaut am rechten Rand hervor
  const b0 = await first.nth(0).boundingBox();
  const b1 = await first.nth(1).boundingBox();
  const b2 = await first.nth(2).boundingBox();
  expect(b0 && b1 && b2 && b0.width === b1.width && b1.width === b2.width && b0.height === b1.height).toBe(
    true,
  );
  expect(b1 && b1.x < 390 && b1.x + b1.width > 390).toBe(true);
  const track = sections.nth(0).getByRole('list', { name: 'Profilvorschläge' });
  expect(await track.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y pinch-zoom');
  expect(await track.evaluate((el) => getComputedStyle(el).scrollSnapType)).toContain('mandatory');

  // waagerecht wischen: weiter zur nächsten Karte, senkrecht bleibt der Feed frei
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const box = (await track.boundingBox()) as { x: number; y: number; width: number; height: number };
  const y = box.y + box.height / 2;
  expect(await track.evaluate((el) => el.scrollLeft)).toBe(0);
  await touch('touchStart', 300, y);
  for (const x of [280, 240, 200, 160, 120]) await touch('touchMove', x, y + 2);
  await touch('touchEnd', 120, y + 2);
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
  // das Einrasten (sanftes Gleiten) abwarten, bevor der Stand gemessen wird
  await expect
    .poll(async () => {
      const a = await track.evaluate((el) => el.scrollLeft);
      await page.waitForTimeout(250);
      return a === (await track.evaluate((el) => el.scrollLeft));
    })
    .toBe(true);
  const topBefore = await mainTop(page);
  expect(Math.abs(topBefore - (await mainTop(page)))).toBeLessThan(2);
  // senkrechter Zug über dem Karussell: der Feed scrollt, das Karussell bleibt stehen
  const left = await track.evaluate((el) => el.scrollLeft);
  await touch('touchStart', 200, y);
  for (const dy of [-30, -80, -140, -200]) await touch('touchMove', 202, y + dy);
  await touch('touchEnd', 202, y - 200);
  await expect.poll(() => mainTop(page)).toBeGreaterThan(topBefore + 50);
  expect(await track.evaluate((el) => el.scrollLeft)).toBe(left);
  // Rückwärts: nach rechts wischen
  await track.scrollIntoViewIfNeeded();
  const box2 = (await track.boundingBox()) as { x: number; y: number; height: number };
  const y2 = box2.y + box2.height / 2;
  await touch('touchStart', 100, y2);
  for (const x of [130, 170, 210, 260, 300]) await touch('touchMove', x, y2 + 2);
  await touch('touchEnd', 300, y2 + 2);
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeLessThan(left);

  // Folgen: offenes Konto → „Gefolgt“, privates → „Angefragt“; Feed wird nicht neu geladen, Position bleibt
  await first.nth(0).scrollIntoViewIfNeeded();
  const feedCalls = () => calls.filter((c) => /rpc\/feed$/.test(c)).length;
  const feedBefore = feedCalls();
  const top = await mainTop(page);
  await first.nth(0).getByRole('button', { name: 'Angler 1 folgen' }).click();
  await expect(first.nth(0).getByRole('button', { name: 'Gefolgt' })).toBeVisible();
  // Die zweite Karte schaut am Rand nur halb hervor: wie eine Person erst weiterblättern. Sonst scrollt Playwright
  // beim Klick auf den halb verdeckten Knopf die ganze Seite, und der Positionsvergleich unten misst das Testgerät.
  await first.nth(1).evaluate((el) => el.parentElement?.scrollIntoView({ inline: 'start', block: 'nearest' }));
  await expect
    .poll(async () => {
      const a = await track.evaluate((el) => el.scrollLeft);
      await page.waitForTimeout(250);
      return a === (await track.evaluate((el) => el.scrollLeft));
    })
    .toBe(true);
  await first.nth(1).getByRole('button', { name: 'Angler 2 folgen' }).click();
  await expect(first.nth(1).getByRole('button', { name: 'Angefragt' })).toBeVisible();
  expect(calls.filter((c) => /rpc\/follow_user$/.test(c))).toHaveLength(2);
  expect(feedCalls()).toBe(feedBefore);
  expect(Math.abs((await mainTop(page)) - top)).toBeLessThan(80);
  // Gefolgtes lässt sich nicht noch einmal „folgen“
  await first.nth(0).getByRole('button', { name: 'Gefolgt' }).click({ force: true });
  expect(calls.filter((c) => /rpc\/follow_user$/.test(c))).toHaveLength(2);

  // Ausblenden: Karte weg, der Server merkt es; das zweite Karussell bleibt unverändert
  await first.nth(4).scrollIntoViewIfNeeded();
  await first.nth(4).getByRole('button', { name: 'Angler 5 ausblenden' }).click();
  await expect(sections.nth(0).getByRole('article')).toHaveCount(9);
  await expect(sections.nth(1).getByRole('article')).toHaveCount(10);
  expect(calls.suggest.dismissed).toEqual(['u-s5']);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('SUG-2: wenige Beiträge, zu wenige oder keine Vorschläge – der Feed bleibt, wie er ist', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [], feedRows(2));
  calls.suggest.list.push(...Array.from({ length: 4 }, (_, i) => sugRow(i + 1)));
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  await expect(page.getByRole('article').nth(1)).toBeVisible();
  // bei nur 2 Beiträgen steht das Karussell am Ende der Beiträge
  const section = page.getByRole('region', { name: 'Angler entdecken' });
  await expect(section).toHaveCount(1);
  expect(await section.evaluate(articlesBefore)).toBe(2);
  await expect(section.getByRole('article')).toHaveCount(4);

  // zu wenige Vorschläge (2): kein Karussell
  calls.suggest.list.splice(2);
  await page.goto('/feed/entdecken');
  await page.goto('/feed');
  await expect(page.getByRole('article').nth(1)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Angler entdecken' })).toHaveCount(0);
  await expect(page.getByText('Das waren alle Beiträge.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('SUG-3: leerer Feed zeigt „Leute finden“ und darunter die Vorschläge; Entdecken-Reiter ohne Vorschläge', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [], []);
  calls.suggest.list.push(...Array.from({ length: 5 }, (_, i) => sugRow(i + 1)));
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  await expect(page.getByRole('link', { name: 'Leute finden' })).toBeVisible();
  const section = page.getByRole('region', { name: 'Angler entdecken' });
  await expect(section.getByRole('article')).toHaveCount(5);
  await page.getByRole('link', { name: 'Entdecken' }).click();
  await expect(page.getByRole('heading', { name: 'Noch nichts zu entdecken' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Angler entdecken' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('SUG-4: Fehler beim Laden der Vorschläge stören den Feed nicht; ohne Anmeldung keine Anfrage', async ({
  page,
}) => {
  const calls = await fakeSupabase(page, [], [], feedRows(6));
  await page.route('**/rest/v1/rpc/suggest_anglers', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  await expect(page.getByRole('article').nth(5)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Angler entdecken' })).toHaveCount(0);
  expect(calls.suggest.asked).toBe(0);
});

test('SUG-5: Einstellungen – Auffindbarkeit, Gewässer (nur Kennung und Name), grobe Region nur nach Freigabe', async ({
  page,
  context,
}) => {
  test.slow();
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  // Fänge mit Gewässer, einer mit eigenem Namen: nur der Name aus den Gewässerdaten geht hoch
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('fangpunkt');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const now = new Date().toISOString();
    const base = { createdAt: now, updatedAt: now, rev: 1, at: now, tz: 'Europe/Berlin', outcome: 'caught' };
    const tx = db.transaction(['catches'], 'readwrite');
    const store = tx.objectStore('catches');
    store.put({
      ...base,
      id: 'w1',
      waterId: 'osm:w35044256',
      waterSnapshot: { name: 'De Wittsee', centroid: { lat: 51.3, lng: 6.2 }, place: 'Nettetal' },
      position: { lat: 51.31234, lng: 6.21234, source: 'gps' },
      notes: 'Geheimer Spot',
    });
    store.put({
      ...base,
      id: 'w2',
      waterId: 'osm:w999',
      waterSnapshot: { customName: 'Mein Geheimsee' },
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.goto('/mehr/konto/privatsphaere');
  await waitForApp(page);
  const section = page.getByRole('region', { name: 'Angler entdecken' });
  const discoverable = section.getByRole('checkbox', { name: 'In Vorschlägen anderer erscheinen' });
  const waters = section.getByRole('checkbox', { name: 'Meine Gewässer für Vorschläge nutzen' });
  const region = section.getByRole('checkbox', { name: 'Angler aus meiner Region vorschlagen' });
  await expect(discoverable).toBeChecked();
  await expect(waters).toBeChecked();
  await expect(region).not.toBeChecked();
  // Standard: Gewässer an – Kennung und Name, sonst nichts (keine Position, Notiz, kein eigener Name)
  await expect.poll(() => calls.suggest.waters).toEqual([{ id: 'osm:w35044256', name: 'De Wittsee' }]);
  expect(JSON.stringify(calls.suggest.waters)).not.toMatch(/Nettetal|51\.3|Geheim/);

  // Region: ohne Standortfreigabe passiert nichts
  await region.click();
  await expect(
    section.getByText('Ohne Standortfreigabe kann die Region nicht genutzt werden.'),
  ).toBeVisible();
  await expect(region).not.toBeChecked();
  expect(calls.suggest.region).toBeUndefined();
  // mit Freigabe: nur der gerundete Rasterpunkt geht hoch
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 51.3263, longitude: 6.2418 });
  await region.click();
  await expect(region).toBeChecked();
  expect(calls.suggest.region).toEqual({ lat: 51.3, lng: 6.2 });
  await region.click();
  await expect.poll(() => calls.suggest.region).toBeUndefined();
  await expect(region).not.toBeChecked();

  // Gewässer aus: die Liste verschwindet vom Server und wird nicht wieder hochgeladen
  await waters.click();
  await expect.poll(() => calls.suggest.waters).toEqual([]);
  expect(calls.suggest.prefs).toEqual({ discoverable: true, waters_on: false });
  const uploads = calls.suggest.waterUploads;
  await page.reload();
  await waitForApp(page);
  await expect(
    section.getByRole('checkbox', { name: 'Meine Gewässer für Vorschläge nutzen' }),
  ).not.toBeChecked();
  expect(calls.suggest.waterUploads).toBe(uploads);
  // nicht auffindbar
  await section.getByRole('checkbox', { name: 'In Vorschlägen anderer erscheinen' }).click();
  await expect.poll(() => calls.suggest.prefs.discoverable).toBe(false);
  expect(errors).toEqual([]);
});

test('AVA-3: langes Drücken auf ein Profilbild zeigt es groß; kurzes Tippen öffnet weiter das Profil', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [], [feedRow({})]);
  calls.avatars.set('u-anna', 'u-anna/0123456789abcdef0123456789abcdef.jpg');
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Feed' }).click();
  const anna = page.getByRole('article', { name: /^Beitrag von Anna/ });
  const avatar = anna.locator('header img');
  await expect(avatar).toHaveJSProperty('naturalWidth', 1);
  const box = (await avatar.boundingBox()) as { x: number; y: number; width: number; height: number };
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const big = page.getByRole('dialog', { name: 'Profilbild groß' });

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at = { x, y }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at] });
  // kurzes Antippen an einer Stelle (ohne page.touchscreen: das Desktop-Projekt hat keinen Touch-Kontext)
  const tap = async (at: { x: number; y: number }) => {
    await touch('touchStart', at);
    await page.waitForTimeout(60);
    await touch('touchEnd', at);
  };

  // kurz drücken: nichts Großes
  await touch('touchStart');
  await page.waitForTimeout(150);
  await touch('touchEnd');
  await page.waitForTimeout(500);
  await expect(big).toHaveCount(0);

  // lang drücken (ohne Bewegung): großes Bild, kein Wechsel ins Profil
  await page.goto('/feed');
  await waitForApp(page);
  await expect(avatar).toHaveJSProperty('naturalWidth', 1);
  await touch('touchStart');
  await expect(big).toBeVisible({ timeout: 3000 });
  await touch('touchEnd');
  await expect(big).toBeVisible();
  await expect(page).toHaveURL(/\/feed$/);
  const img = big.getByRole('img', { name: 'Profilbild' });
  await expect(img).toHaveJSProperty('naturalWidth', 1);
  const size = (await img.boundingBox()) as { width: number; height: number };
  expect(size.width).toBeGreaterThan(300);
  expect(Math.abs(size.width - size.height)).toBeLessThan(2);
  // nicht breiter als der Bildschirm, rund
  expect(size.width).toBeLessThanOrEqual(390);
  expect(await img.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  // Escape schließt
  await page.keyboard.press('Escape');
  await expect(big).toHaveCount(0);

  // lang drücken, dann Tippen schließt (nach kurzer Schutzzeit)
  await touch('touchStart');
  await expect(big).toBeVisible({ timeout: 3000 });
  await touch('touchEnd');
  await page.waitForTimeout(900); // auch nach längerem Halten schließt das Loslassen nicht
  await expect(big).toBeVisible();
  await tap({ x: 20, y: 20 });
  await expect(big).toHaveCount(0);

  // kurzes Tippen: weiter zum Profil
  await expect(avatar).toBeVisible();
  await tap({ x, y });
  await expect(page).toHaveURL(/\/profil\/nutzer\/anna$/);
  expect(errors).toEqual([]);
});

// SIG: Pause, Weiter und Ende in gemeinsamen Sessions (Wunsch Nutzer 2026-11-21)
async function seedGroupSession(page: Page) {
  await page.evaluate(async () => {
    const req = indexedDB.open('fangpunkt');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    const start = new Date(Date.now() - 3_600_000).toISOString().replace('Z', '+00:00');
    await new Promise<void>((resolve) => {
      const tx = db.transaction(['sessions'], 'readwrite');
      tx.objectStore('sessions').put({
        id: 's-sig',
        createdAt: start,
        updatedAt: start,
        rev: 0,
        startAt: start,
        tz: 'Europe/Berlin',
        title: 'Abendansitz',
        groupId: 'g-anna',
      });
      tx.oncomplete = () => resolve();
    });
    db.close();
  });
  await page.reload();
  await waitForApp(page);
}

const nudge = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

const signalRow = (kind: string, id: string, minutesAgo = 1) => ({
  id,
  session_id: 'g-anna',
  kind,
  by_user_id: 'u-anna',
  by_username: 'anna',
  by_display_name: 'Anna',
  at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  session_title: 'Abendansitz',
  session_ended: false,
});

test('SIG-1: Annas Pause erscheint als Frage – Zustimmung pausiert die eigene Session, ohne zurückzumelden', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await seedGroupSession(page);

  calls.group.signals.push(signalRow('pause', 'sig-1'));
  await nudge(page);
  const prompt = page.getByRole('dialog', { name: 'Gemeinsame Session' });
  await expect(prompt).toContainText('Anna macht Pause. Auch pausieren?');
  await animationsDone(prompt);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await prompt.getByRole('button', { name: 'Pausieren' }).click();
  await expect.poll(() => calls.group.signalAnswers).toEqual([{ signal: 'sig-1', accept: true }]);
  await expect(prompt).toHaveCount(0);

  // Die eigene Session ist pausiert – und wurde nicht an die anderen zurückgemeldet
  await page.goto('/fangbuch/sessions/s-sig');
  await waitForApp(page);
  await expect(page.getByText(/Pause seit/)).toBeVisible();
  await page.waitForTimeout(1500);
  expect(calls.group.signalSent).toEqual([]);

  // Eigene Aktion wird gemeldet: Weiter angeln, dann Session beenden
  await page.getByRole('button', { name: 'Weiter angeln' }).click();
  await expect.poll(() => calls.group.signalSent).toEqual([{ session: 'g-anna', what: 'resume' }]);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => calls.group.signalSent.map((s) => s.what)).toEqual(['resume', 'pause']);
  expect(errors).toEqual([]);
});

test('SIG-2: Ablehnen lässt die eigene Session laufen; Ende und Weiter ohne Wirkung werden still beantwortet', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await seedGroupSession(page);

  // „Weiter“, obwohl die eigene Session läuft: nichts zu tun, keine Frage
  calls.group.signals.push(signalRow('resume', 'sig-r'));
  await nudge(page);
  await expect.poll(() => calls.group.signalAnswers).toEqual([{ signal: 'sig-r', accept: false }]);
  await expect(page.getByRole('dialog', { name: 'Gemeinsame Session' })).toHaveCount(0);

  // Ende abgelehnt: Session läuft weiter
  calls.group.signals.push(signalRow('end', 'sig-e'));
  await nudge(page);
  const prompt = page.getByRole('dialog', { name: 'Gemeinsame Session' });
  await expect(prompt).toContainText('Anna beendet die Session. Auch beenden?');
  await prompt.getByRole('button', { name: 'Nein' }).click();
  await expect.poll(() => calls.group.signalAnswers.at(-1)).toEqual({ signal: 'sig-e', accept: false });
  await page.goto('/fangbuch/sessions/s-sig');
  await waitForApp(page);
  await expect(page.getByRole('button', { name: 'Session beenden' })).toBeVisible();

  // Ende angenommen: die eigene Session ist beendet (und wird nicht zurückgemeldet)
  calls.group.signals.push(signalRow('end', 'sig-e2', 0));
  await nudge(page);
  await expect(page.getByRole('dialog', { name: 'Gemeinsame Session' })).toContainText('beendet die Session');
  await page
    .getByRole('dialog', { name: 'Gemeinsame Session' })
    .getByRole('button', { name: 'Session beenden' })
    .click();
  await expect(page.getByRole('button', { name: 'Session beenden' })).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(calls.group.signalSent).toEqual([]);
  expect(errors).toEqual([]);
});

// MODAL: Pop-up für Moderatoren bei neuen Meldungen (Wunsch Nutzer 2026-11-23)
const reportAt = (id: string, msAgo: number, reason = 'abuse', type = 'post') => ({
  id,
  target_type: type,
  target_id: `t-${id}`,
  reason,
  details: 'GEHEIMER Inhalt',
  status: 'open',
  created_at: new Date(Date.now() - msAgo).toISOString(),
  reporter: 'u-ben',
  reporter_name: 'Ben',
  target_user: 'u-anna',
  target_name: 'Anna',
  target_username: 'anna',
  target_banned: false,
  open_against: 1,
});

test('MODAL-1: neue Meldung zeigt das Band mit Art und Grund – ohne Inhalt, Später merkt sich die Meldung', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.mod.moderator = true;
  calls.mod.alerts = true;
  calls.mod.reports.push(reportAt('r-new', 5 * 60_000));
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/');
  const band = page.getByRole('alert').filter({ hasText: 'Neue Meldung' });
  await expect(band).toBeVisible();
  await expect(band).toContainText('Beitrag · Grund:');
  await expect(band).not.toContainText('GEHEIMER');
  await expect(band).not.toContainText('Ben');
  await page.waitForTimeout(500); // Einblenden (die Dauerbewegung des Punktes endet nie)
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  // Später: weg, auch nach dem Neuladen
  await band.getByRole('button', { name: 'Später' }).click();
  await expect(band).toHaveCount(0);
  await page.reload();
  await waitForApp(page);
  await page.waitForTimeout(800);
  await expect(page.getByRole('alert').filter({ hasText: 'Neue Meldung' })).toHaveCount(0);
  // eine weitere Meldung zeigt es wieder, mit Zähler
  calls.mod.reports.push(reportAt('r-2', 60_000, 'spam', 'spot'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const again = page.getByRole('alert').filter({ hasText: 'Neue Meldung' });
  await expect(again).toContainText('Geteilter Spot · Grund:');
  await expect(again).toContainText('2 Meldungen offen');
  await again.getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(page).toHaveURL(/\/moderation\/meldungen$/);
  expect(errors).toEqual([]);
});

test('MODAL-2: Meldung seit über 20 Stunden offen → Vollbild, „In 30 Minuten erinnern“ gibt Ruhe', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.mod.moderator = true;
  calls.mod.alerts = true;
  calls.mod.reports.push(reportAt('r-old', 21 * 3_600_000), reportAt('r-new', 60_000, 'spam'));
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/');
  const full = page.getByRole('dialog', { name: 'Meldungen warten' });
  await expect(full).toBeVisible();
  await expect(full).toContainText('2 offene Meldungen');
  await expect(full).toContainText('seit 21 Stunden offen');
  await page.waitForTimeout(500);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
  ).toEqual([]);
  await full.getByRole('button', { name: 'In 30 Minuten erinnern' }).click();
  await expect(full).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog', { name: 'Meldungen warten' })).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'Neue Meldung' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('MODAL-3: normale Konten sehen nie ein Pop-up und fragen nicht danach', async ({ page }) => {
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  calls.mod.alerts = true;
  calls.mod.reports.push(reportAt('r-new', 60_000));
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/');
  await waitForApp(page);
  await page.waitForTimeout(1000);
  await expect(page.getByRole('alert').filter({ hasText: 'Neue Meldung' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Meldungen warten' })).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------------------------------------
// Cloud-Sicherung (BACKUP_PLAN.md, Etappe 4)
// ---------------------------------------------------------------------------------------------------------------------

const CLOUD_FLAG = 'fangpunkt.e2e.cloudBackup';

/** Einen Ort direkt in die Datenbank legen (ohne die Karte zu bedienen) */
async function seedPlace(page: Page, id: string, name = 'Steg Test') {
  await page.evaluate(
    ([pid, pname]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('fangpunkt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('places', 'readwrite');
          const at = '2026-11-01T10:00:00.000Z';
          tx.objectStore('places').put({
            id: pid,
            createdAt: at,
            updatedAt: at,
            rev: 0,
            type: 'spot',
            name: pname,
            position: { lat: 51.2, lng: 6.8, source: 'gps' },
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    [id, name],
  );
}

const countPlaces = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('fangpunkt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('places').objectStore('places').count();
          req.onsuccess = () => resolve(req.result);
        };
      }),
  );

/** Angemeldet, ein Ort vorhanden, Zustimmungsfenster für Tests eingeschaltet */
async function cloudSetup(page: Page) {
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/');
  await waitForApp(page);
  await seedPlace(page, 'place-e2e-1');
  await page.evaluate((k) => localStorage.setItem(k, '1'), CLOUD_FLAG);
  return calls;
}

test('CLOUD-1: Zustimmungsfenster → Ja → der Ort wird gesichert, Stand und Verbrauch erscheinen, „Jetzt sichern“', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await cloudSetup(page);
  await page.reload();
  await waitForApp(page);
  const dialog = page.getByRole('dialog', { name: 'Fangbuch in der Cloud sichern?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Nur du kannst sie lesen');
  await animationsDone(dialog);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  }
  // vor dem Ja wird nichts gesendet
  expect(calls.filter((c) => c.includes('backup_'))).toEqual([]);
  await dialog.getByRole('button', { name: 'Sicherung einschalten' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => [...calls.cloud.rows.keys()]).toContain('place:place-e2e-1');
  expect(calls.cloud.rows.get('place:place-e2e-1')?.['data']).toMatchObject({ name: 'Steg Test' });

  await page.goto('/mehr/daten');
  await waitForApp(page);
  const section = page.getByRole('region', { name: 'Cloud-Sicherung' });
  await expect(section.getByRole('switch', { name: 'Cloud-Sicherung' })).toBeChecked();
  await expect(section).toContainText('Zuletzt gesichert');
  await expect(section).toContainText('von 500 MB belegt');
  await section.getByRole('button', { name: 'Jetzt sichern' }).click();
  await expect(section).toContainText('Alles ist schon gesichert.');
  // nach einem Neuladen kein erneutes Fenster
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('dialog', { name: 'Fangbuch in der Cloud sichern?' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('CLOUD-2: „Nicht jetzt“ sichert nichts und fragt nicht wieder; später per Schalter einschalten', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await cloudSetup(page);
  await page.reload();
  await waitForApp(page);
  const dialog = page.getByRole('dialog', { name: 'Fangbuch in der Cloud sichern?' });
  await dialog.getByRole('button', { name: 'Nicht jetzt' }).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(calls.cloud.rows.size).toBe(0);
  await page.reload();
  await waitForApp(page);
  await page.waitForTimeout(500);
  await expect(dialog).toHaveCount(0);

  await page.goto('/mehr/daten');
  await waitForApp(page);
  const section = page.getByRole('region', { name: 'Cloud-Sicherung' });
  const sw = section.getByRole('switch', { name: 'Cloud-Sicherung' });
  await expect(sw).not.toBeChecked();
  await sw.click();
  await expect(sw).toBeChecked();
  await expect.poll(() => [...calls.cloud.rows.keys()]).toContain('place:place-e2e-1');
  expect(errors).toEqual([]);
});

test('CLOUD-3: Ort lokal gelöscht → aus der Cloud wiederherstellen mit Vorschau; Cloud-Sicherung löschen', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await cloudSetup(page);
  await page.reload();
  await waitForApp(page);
  await page
    .getByRole('dialog', { name: 'Fangbuch in der Cloud sichern?' })
    .getByRole('button', { name: 'Sicherung einschalten' })
    .click();
  await expect.poll(() => calls.cloud.rows.size).toBeGreaterThan(0);

  // lokal löschen
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('fangpunkt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('places', 'readwrite');
          tx.objectStore('places').clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  expect(await countPlaces(page)).toBe(0);

  await page.goto('/mehr/daten');
  await waitForApp(page);
  await page.getByRole('button', { name: 'Aus der Cloud wiederherstellen' }).click();
  const preview = page.getByRole('region', { name: 'Was würde importiert?' });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Cloud-Sicherung');
  await preview.getByRole('button', { name: /Datens(atz|ätze) importieren/ }).click();
  await expect.poll(() => countPlaces(page)).toBe(1);

  // Cloud-Sicherung löschen
  page.once('dialog', (d) => void d.accept());
  const section = page.getByRole('region', { name: 'Cloud-Sicherung' });
  await section.getByRole('button', { name: 'Cloud-Sicherung löschen' }).click();
  await expect(section).toContainText('Die Cloud-Sicherung ist gelöscht.');
  expect(calls.cloud.rows.size).toBe(0);
  await expect(section.getByRole('switch', { name: 'Cloud-Sicherung' })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('CLOUD-4: Grenze erreicht → Hinweis statt Erfolg', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await cloudSetup(page);
  calls.cloud.fail = 'backup_quota';
  await page.reload();
  await waitForApp(page);
  await page
    .getByRole('dialog', { name: 'Fangbuch in der Cloud sichern?' })
    .getByRole('button', { name: 'Sicherung einschalten' })
    .click();
  // erst abwarten, bis der Lauf den Fehler bekommen hat (sonst bricht das Neuladen ihn ab)
  await expect.poll(() => calls.filter((c) => c.includes('rpc/backup_put')).length).toBeGreaterThan(0);
  await page.goto('/mehr/daten');
  await waitForApp(page);
  const section = page.getByRole('region', { name: 'Cloud-Sicherung' });
  await expect(section).toContainText('Der Cloud-Speicher ist voll');
  expect(calls.cloud.rows.size).toBe(0);
  // der vorgegebene Fehler des nachgebildeten Servers (400) erscheint als Konsolenmeldung
  expect(errors.filter((e) => !e.includes('status of 400'))).toEqual([]);
});

test('FDB-1: Feedback-Bogen – ohne Konto nur ein Hinweis; angemeldet mit Art, Sternen, Bereich und Text abschicken', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/mehr/feedback');
  await waitForApp(page);
  await expect(page.getByText('Zum Absenden brauchst du ein Konto.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abschicken' })).toHaveCount(0);

  await signInWithProfile(page, 'kevin');
  await page.goto('/mehr/feedback');
  await waitForApp(page);
  const send = page.getByRole('button', { name: 'Abschicken' });
  await expect(send).toBeDisabled();
  await page.getByRole('radio', { name: 'Fehler' }).check();
  await page.getByRole('group', { name: 'Wie gefällt dir Fangpunkt?' }).getByRole('button', { name: '4 Sterne' }).click();
  await page.getByRole('group', { name: 'Karte' }).getByRole('button', { name: '5 Sterne' }).click();
  await page.getByRole('textbox', { name: 'Deine Nachricht' }).fill('  Die Karte ruckelt beim Zoomen.  ');
  await page.getByRole('checkbox', { name: 'Rückmeldung erwünscht' }).check();
  await expect(send).toBeEnabled();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  }
  await send.click();
  await expect(page.getByText('Danke! Dein Feedback ist bei uns angekommen.')).toBeVisible();
  expect(calls.mod.feedback).toHaveLength(1);
  expect(calls.mod.feedback[0]).toMatchObject({
    kind: 'bug',
    rating: 4,
    areas: { map: 5 },
    message: 'Die Karte ruckelt beim Zoomen.',
    wants_reply: true,
    platform: 'web',
  });
  expect(errors).toEqual([]);
});

test('FDB-2: Feedback in der Verwaltung – Zahl, Bogen mit Bewertungen, Stand und Notiz setzen', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.mod.moderator = true;
  calls.mod.feedback.push({
    id: 'fb-1',
    created_at: '2026-11-29T10:00:00Z',
    kind: 'idea',
    rating: 5,
    areas: { map: 4, weather: 2 },
    message: 'Mehr Gewässerfotos bitte.',
    wants_reply: true,
    app_version: '1.0.0',
    platform: 'ios-app',
    status: 'open',
    note: null,
    handled_at: null,
    handled_by_name: null,
    user_id: 'u-bert',
    user_name: 'Bert',
    user_username: 'bert',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/moderation/verwaltung');
  await expect(page.getByRole('link', { name: /Feedback/ })).toContainText('1 neu');
  await page.getByRole('link', { name: /Feedback/ }).click();
  await expect(page).toHaveURL(/\/moderation\/verwaltung\/feedback$/);
  const item = page.getByRole('listitem').filter({ hasText: 'Mehr Gewässerfotos bitte.' });
  await expect(item).toContainText('Idee');
  await expect(item).toContainText('Bert');
  await expect(item).toContainText('iPhone-App 1.0.0');
  await expect(item).toContainText('Gesamt 5 von 5');
  await expect(item).toContainText('Karte 4 von 5');
  await expect(item).toContainText('Rückmeldung erwünscht');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  }
  await item.getByRole('textbox', { name: /Interne Notiz/ }).fill('Passt zur Fotoliste');
  await item.getByRole('button', { name: 'Erledigt' }).click();
  await expect(page.getByText('Kein neues Feedback.')).toBeVisible();
  expect(calls.mod.feedback[0]).toMatchObject({ status: 'done', note: 'Passt zur Fotoliste' });
  await page.getByRole('radio', { name: 'Erledigt' }).check();
  await expect(page.getByRole('listitem').filter({ hasText: 'Mehr Gewässerfotos bitte.' })).toContainText(
    'Zuletzt: Kevin',
  );
  expect(errors).toEqual([]);
});

test('FDB-3: Antwort auf Feedback – Schnellantwort in der Verwaltung, die Person liest sie unter „Dein Feedback“', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.mod.moderator = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');

  // zwei Bögen: einer mit, einer ohne Wunsch nach Rückmeldung
  for (const [text, wants] of [
    ['Bitte einen Dunkelmodus', true],
    ['Alles gut so', false],
  ] as const) {
    await page.goto('/mehr/feedback');
    await waitForApp(page);
    await page.getByRole('textbox', { name: 'Deine Nachricht' }).fill(text);
    if (wants) await page.getByRole('checkbox', { name: 'Rückmeldung erwünscht' }).check();
    await page.getByRole('button', { name: 'Abschicken' }).click();
    await expect(page.getByText('Danke! Dein Feedback ist bei uns angekommen.')).toBeVisible();
  }
  await expect(page.getByText('Antwort von Fangpunkt')).toHaveCount(0);

  await page.goto('/moderation/verwaltung/feedback');
  const noWish = page.getByRole('listitem').filter({ hasText: 'Alles gut so' });
  await expect(noWish).toBeVisible();
  await expect(noWish.getByRole('button', { name: 'Antworten' })).toHaveCount(0);
  const wish = page.getByRole('listitem').filter({ hasText: 'Bitte einen Dunkelmodus' });
  const send = wish.getByRole('button', { name: 'Antworten', exact: true });
  await expect(send).toBeDisabled();
  await wish.getByRole('button', { name: 'Kommt in einer der nächsten Versionen.' }).click();
  await expect(wish.getByRole('textbox', { name: /Antwort an die Person/ })).toHaveValue(
    'Kommt in einer der nächsten Versionen.',
  );
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  }
  await send.click();
  await expect(page.getByText('Antwort gesendet. Die Person bekommt eine Mitteilung.')).toBeVisible();
  expect(calls.mod.feedback.find((f) => f['message'] === 'Bitte einen Dunkelmodus')).toMatchObject({
    reply: 'Kommt in einer der nächsten Versionen.',
    status: 'done',
  });
  // beantwortet: Antwort steht da, keine zweite Antwort möglich
  await page.getByRole('radio', { name: 'Alle' }).check();
  const done = page.getByRole('listitem').filter({ hasText: 'Bitte einen Dunkelmodus' });
  await expect(done).toContainText('Antwort: Kommt in einer der nächsten Versionen.');
  await expect(done.getByRole('button', { name: 'Antworten', exact: true })).toHaveCount(0);

  // die Person liest die Antwort
  await page.goto('/mehr/feedback');
  await waitForApp(page);
  const mine = page.getByRole('region', { name: 'Dein Feedback' });
  await expect(mine).toContainText('Bitte einen Dunkelmodus');
  await expect(mine).toContainText('Antwort von Fangpunkt');
  await expect(mine).toContainText('Kommt in einer der nächsten Versionen.');
  await expect(mine.getByRole('listitem').filter({ hasText: 'Alles gut so' })).not.toContainText('Antwort von Fangpunkt');
  expect(errors).toEqual([]);
});

test('FDX-2: Fischdex – Arten gehen mit Jahr an den Server, Sichtbarkeit wählbar, im Profil anderer nur wenn freigegeben', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page);
  calls.people.profiles.set('anna', {
    user_id: 'u-anna',
    username: 'anna',
    display_name: 'Anna Hecht',
    badges: [],
    relation: 'following',
    follower_count: 1,
  });
  calls.people.profiles.set('fremd', {
    user_id: 'u-fremd',
    username: 'fremd',
    display_name: 'Fremder Angler',
    badges: [],
    relation: 'none',
  });
  calls.people.dex.set('u-anna', [
    { visible: true, species: 'pike', first_year: 2025 },
    { visible: true, species: 'perch', first_year: 2024 },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('fangpunkt');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const created = '2025-06-10T08:00:00.000Z';
    const tx = db.transaction('catches', 'readwrite');
    tx.objectStore('catches').put({
      id: 'dex-1',
      createdAt: created,
      updatedAt: created,
      rev: 1,
      at: '2025-06-10T10:00:00+02:00',
      tz: 'Europe/Berlin',
      outcome: 'caught',
      speciesId: 'perch',
      speciesCertainty: 'certain',
      waterSnapshot: { name: 'GEHEIMER See' },
    });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  });
  await page.goto('/profil');
  await waitForApp(page);
  // nur Art und Jahr gehen hoch – kein Gewässer, keine Position, keine Zahl
  await expect.poll(() => calls.people.dexUploads.length).toBe(1);
  expect(calls.people.dexUploads[0]).toEqual([{ species: 'perch', year: 2025 }]);
  expect(JSON.stringify(calls.people.dexUploads)).not.toContain('GEHEIMER');
  await page.reload();
  await waitForApp(page);
  await page.waitForTimeout(500);
  expect(calls.people.dexUploads.length).toBe(1);

  // Sichtbarkeit unter Privatsphäre: Standard Follower, „Niemand“ wird sofort gespeichert
  await page.goto('/mehr/konto/privatsphaere');
  await waitForApp(page);
  const choice = page.getByRole('group', { name: 'Wer sieht deinen Fischdex?' });
  await expect(choice.getByRole('radio', { name: 'Follower' })).toBeChecked();
  await choice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await choice.getByRole('radio', { name: 'Niemand' }).click();
  await expect.poll(() => calls.people.dexVisibility).toBe('private');
  await expect(page.getByText('Nur du siehst deinen Fischdex.')).toBeVisible();

  // Profil anderer: Fischdex nur, wenn freigegeben
  await page.goto('/profil/nutzer/anna');
  await waitForApp(page);
  const card = page.getByRole('region', { name: /^Fischdex/ });
  await expect(card).toContainText(/2 von \d+/);
  await expect(card).toContainText('Hecht');
  await animationsDone(page.locator('body'));
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  }
  await page.goto('/profil/nutzer/fremd');
  await expect(page.getByRole('heading', { level: 1, name: 'Fremder Angler' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('region', { name: /^Fischdex/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('TAG-1: Person im neuen Beitrag markieren – Foto antippen, Person wählen, Markierung geht mit dem Beitrag zum Server', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil/neu');
  await waitForApp(page);
  // ohne Foto keine Zeile
  await expect(page.getByRole('button', { name: /^Personen markieren/ })).toHaveCount(0);
  await page.getByLabel('Fotos wählen').setInputFiles(await jpegFile(page));
  await page.getByRole('button', { name: /^Personen markieren/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Personen markieren' });
  await animationsDone(sheet);
  await sheet.getByRole('button', { name: 'Foto antippen, um eine Person zu markieren' }).click();
  await sheet.getByRole('button', { name: /Anna/ }).click();
  await expect(sheet.getByRole('button', { name: 'Markierung von Anna entfernen' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('button', { name: /^Personen markieren/ })).toContainText('1 Person');

  // „Nur ich“: keine Markierungen (nur sichtbare Beiträge)
  await page.getByRole('button', { name: /^Sichtbar für/ }).click();
  const vis = page.getByRole('dialog', { name: 'Sichtbar für' });
  await animationsDone(vis);
  await vis.getByRole('radio', { name: 'Nur ich' }).check({ force: true });
  await vis.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('button', { name: /^Personen markieren/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Sichtbar für/ }).click();
  await animationsDone(vis);
  await vis.getByRole('radio', { name: 'Follower' }).check({ force: true });
  await vis.getByRole('button', { name: 'Fertig' }).click();

  await page.getByRole('button', { name: 'Posten' }).click();
  await expect.poll(() => calls.tagging.set.length).toBe(1);
  const sent = calls.tagging.set[0];
  expect(sent?.tags).toHaveLength(1);
  expect(sent?.tags[0]).toMatchObject({ user: 'u-anna', photo: 0 });
  expect(sent?.tags[0]?.x).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('TAG-2: markierte Person im Feed – Namen zeigen, eigene Markierung entfernen', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  calls.tagging.rows.push(
    { post_id: 'post-anna-1', user_id: 'u-1', username: 'kevin', display_name: 'Kevin', photo_index: 0, x: 0.3, y: 0.6 },
    { post_id: 'post-anna-1', user_id: 'u-bert', username: 'bert', display_name: 'Bert', photo_index: 0, x: 0.7, y: 0.4 },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/feed');
  await waitForApp(page);
  const card = page.getByRole('article', { name: /Beitrag von Anna/ });
  await expect(card.getByText('Kevin')).toHaveCount(0);
  await card.getByRole('button', { name: 'Markierte Personen zeigen' }).click();
  await expect(card.getByRole('link', { name: 'Kevin' })).toBeVisible();
  await expect(card.getByRole('link', { name: 'Bert' })).toBeVisible();
  // nur die eigene Markierung lässt sich entfernen (Anna ist die Verfasserin, nicht ich)
  await expect(card.getByRole('button', { name: 'Markierung von Bert entfernen' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Markierung von Kevin entfernen' }).click();
  await expect.poll(() => calls.tagging.removed).toEqual([{ post: 'post-anna-1', who: 'u-1' }]);
  await expect(card.getByRole('link', { name: 'Kevin' })).toHaveCount(0);
  await expect(card.getByRole('link', { name: 'Bert' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('TAG-3: Profil – Reiter Beiträge | Markiert trennt eigene von markierten Fotos', async ({ page }) => {
  const errors = collectErrors(page);
  const calls = await fakeSupabase(page, [], [{ ...ANNA }], [FEED_ANNA]);
  calls.tagging.tagged.push(FEED_ANNA);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithProfile(page, 'kevin');
  await page.goto('/profil');
  await waitForApp(page);
  const tabs = page.getByRole('navigation', { name: 'Ansicht' });
  await expect(tabs.getByRole('link', { name: 'Beiträge' })).toHaveAttribute('aria-current', 'page');
  // Reiterwechsel springt nicht nach oben: Seite ist dieselbe, die Scrollposition bleibt
  await page.locator('#main').evaluate((el) => {
    const pad = document.createElement('div');
    pad.style.height = '2000px';
    pad.id = 'tmp-pad';
    el.appendChild(pad);
  });
  const mainScroll = () => page.locator('#main').evaluate((el) => el.scrollTop);
  await tabs.scrollIntoViewIfNeeded();
  await page.locator('#main').evaluate((el) => el.scrollTo(0, 120));
  const before = await mainScroll();
  expect(before).toBeGreaterThan(0);
  await tabs.getByRole('link', { name: 'Markiert' }).click();
  await expect(page).toHaveURL(/\/profil\/markiert$/);
  expect(await mainScroll()).toBeGreaterThan(0);
  const tile = page.getByRole('link', { name: /Beitrag von Anna, in dem markiert/ });
  await expect(tile).toBeVisible();
  await expect(tile.getByText('Anna')).toBeVisible();
  await tabs.getByRole('link', { name: 'Beiträge' }).click();
  await expect(page).toHaveURL(/\/profil$/);
  expect(errors).toEqual([]);
});
