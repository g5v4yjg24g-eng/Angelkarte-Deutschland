// Admin → Verwaltung → Feedback (Wunsch Nutzer 2026-11-29): Bögen der Nutzer nach Stand, mit Bewertungen, Nachricht,
// Gerät und Absender; Stand setzen und interne Notiz. Die Person sieht weder Stand noch Notiz.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { de } from '../../../i18n/de';
import { Page } from '../../../design/components/Page';
import { Button } from '../../../design/components/Button';
import { TextArea } from '../../../design/components/Field';
import { Notice } from '../../../design/components/Notice';
import { SegmentedControl } from '../../../design/components/SegmentedControl';
import { Toast } from '../../../design/components/Toast';
import {
  FEEDBACK_AREAS,
  REPLY_MAX,
  canReply,
  replyErrorKind,
  replyIssue,
  type FeedbackStatus,
  type ModFeedback,
} from '../../../domain/feedback';
import { useProviders } from '../../../ports/providersContext';
import { ADMIN_BASE, adminUser } from './adminPaths';
import { modDate, modErrorText } from './modErrors';
import styles from './ModAdmin.module.css';

const t = de.modAdmin.feedback;
type Filter = FeedbackStatus | 'all';
const FILTERS = (['open', 'in_progress', 'done', 'all'] as const).map((value) => ({
  value,
  label: t.states[value],
}));

function Item({
  item,
  onSet,
  onReply,
}: {
  item: ModFeedback;
  onSet: (s: FeedbackStatus, note: string) => Promise<void>;
  onReply: (text: string) => Promise<string | undefined>;
}) {
  const [note, setNote] = useState(item.note ?? '');
  const [answer, setAnswer] = useState('');
  const [replyError, setReplyError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = async (s: FeedbackStatus) => {
    setBusy(true);
    try {
      await onSet(s, note);
    } finally {
      setBusy(false);
    }
  };
  const sendReply = async () => {
    setBusy(true);
    setReplyError(undefined);
    try {
      setReplyError(await onReply(answer));
    } finally {
      setBusy(false);
    }
  };
  const rated = FEEDBACK_AREAS.filter((a) => item.areas[a] !== undefined);
  return (
    <li className={styles.item}>
      <span className={styles.row}>
        <strong>{t.kinds[item.kind]}</strong>
        <span className={item.status === 'open' ? styles.tagDanger : styles.tag}>{t.states[item.status]}</span>
      </span>
      <span className="muted">
        {t.from(
          item.userName
            ? `${item.userName}${item.username ? ` ${de.modAdmin.handle(item.username)}` : ''}`
            : '–',
          modDate(item.createdAt),
        )}{' '}
        · {t.device(item.platform, item.appVersion)}
      </span>
      {(item.rating !== undefined || rated.length > 0) && (
        <span className={styles.row}>
          {item.rating !== undefined && <span className={styles.tag}>{t.overall(item.rating)}</span>}
          {rated.map((a) => (
            <span key={a} className={styles.tag}>
              {t.area(de.feedback.areas[a], item.areas[a] ?? 0)}
            </span>
          ))}
        </span>
      )}
      {item.message ? <p className={styles.quote}>{item.message}</p> : <span className="muted">{t.noText}</span>}
      {item.wantsReply && <span className={styles.tag}>{t.wantsReply}</span>}
      {item.handledAt && item.status !== 'open' && (
        <span className="muted">{t.handled(item.handledByName ?? '–', modDate(item.handledAt))}</span>
      )}
      {item.reply && (
        <>
          <p className={styles.quote}>{t.replyShown(item.reply)}</p>
          {item.repliedAt && (
            <span className="muted">{t.replied(item.repliedByName ?? '–', modDate(item.repliedAt))}</span>
          )}
        </>
      )}
      {canReply(item) && (
        <div className={styles.form}>
          <TextArea
            label={t.replyLabel}
            rows={3}
            maxLength={REPLY_MAX}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <span className={`muted ${styles.small}`}>{t.replyCount(answer.length, REPLY_MAX)}</span>
          <div className={styles.buttons} role="group" aria-label={t.quickTitle}>
            {t.quick.map((q) => (
              <Button key={q} variant="secondary" disabled={busy} onClick={() => setAnswer(q)}>
                {q}
              </Button>
            ))}
          </div>
          {replyError && <Notice tone="error">{replyError}</Notice>}
          <Button disabled={busy || !!replyIssue(answer)} onClick={() => void sendReply()}>
            {t.sendReply}
          </Button>
        </div>
      )}
      <TextArea label={t.note} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className={styles.buttons}>
        {item.status !== 'in_progress' && (
          <Button variant="secondary" disabled={busy} onClick={() => void set('in_progress')}>
            {t.setInProgress}
          </Button>
        )}
        {item.status !== 'done' && (
          <Button disabled={busy} onClick={() => void set('done')}>
            {t.setDone}
          </Button>
        )}
        {item.status !== 'open' && (
          <Button variant="secondary" disabled={busy} onClick={() => void set('open')}>
            {t.reopen}
          </Button>
        )}
      </div>
      <span className={styles.links}>
        <Link to={adminUser(item.userId)}>{t.openUser}</Link>
      </span>
    </li>
  );
}

export function FeedbackAdminPage() {
  const { account } = useProviders();
  const [filter, setFilter] = useState<Filter>('open');
  const [loaded, setLoaded] = useState<{ filter: Filter; list?: ModFeedback[]; error?: string }>();
  const [more, setMore] = useState<ModFeedback[]>([]);
  const [toast, setToast] = useState<string>();
  const list = loaded?.filter === filter ? loaded.list : undefined;
  const error = loaded?.filter === filter ? loaded.error : undefined;
  const all = list ? [...list, ...more] : undefined;

  const load = useCallback(
    (f: Filter) =>
      account
        .modFeedbackList(f)
        .then((l) => {
          setMore([]);
          setLoaded({ filter: f, list: l });
        })
        .catch((e: unknown) => setLoaded({ filter: f, error: modErrorText(e) })),
    [account],
  );

  useEffect(() => {
    // erst nach dem Zeichnen laden (Zustand wird nur asynchron gesetzt)
    const timer = setTimeout(() => void load(filter), 0);
    return () => clearTimeout(timer);
  }, [load, filter]);

  const setStatus = async (id: string, status: FeedbackStatus, note: string) => {
    try {
      await account.modFeedbackSetStatus(id, status, note.trim() || undefined);
      setToast(t.saved);
      await load(filter);
    } catch (e) {
      setToast(modErrorText(e));
    }
  };
  /** liefert eine Fehlermeldung oder undefined bei Erfolg */
  const reply = async (id: string, text: string): Promise<string | undefined> => {
    try {
      await account.modFeedbackReply(id, text.trim());
      setToast(t.replySent);
      await load(filter);
      return undefined;
    } catch (e) {
      return t.replyErrors[replyErrorKind(e as Error)];
    }
  };
  const loadMore = async () => {
    const last = all?.[all.length - 1];
    if (!last) return;
    try {
      const next = await account.modFeedbackList(filter, last.createdAt);
      setMore((m) => [...m, ...next]);
    } catch (e) {
      setToast(modErrorText(e));
    }
  };

  return (
    <Page title={t.title} back={`${ADMIN_BASE}/verwaltung`}>
      <SegmentedControl label={t.filter} options={FILTERS} value={filter} onChange={setFilter} />
      {error && <Notice tone="error">{error}</Notice>}
      {!all && !error && <p className="muted">{de.modAdmin.loading}</p>}
      {all?.length === 0 && <p className="muted">{filter === 'open' ? t.emptyOpen : t.empty}</p>}
      {all && all.length > 0 && (
        <ul className={styles.list}>
          {all.map((f) => (
            <Item
              key={`${f.id}-${f.status}-${f.note ?? ''}-${f.reply ?? ''}`}
              item={f}
              onSet={(s, n) => setStatus(f.id, s, n)}
              onReply={(text) => reply(f.id, text)}
            />
          ))}
        </ul>
      )}
      {list && list.length >= 50 && more.length % 50 === 0 && (
        <Button variant="secondary" onClick={() => void loadMore()}>
          {t.more}
        </Button>
      )}
      {toast && <Toast onDismiss={() => setToast(undefined)}>{toast}</Toast>}
    </Page>
  );
}
