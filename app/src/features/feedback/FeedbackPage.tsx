// Feedback-Bogen (Wunsch Nutzer 2026-11-29; Entscheidungen: nur angemeldete Nutzer, ausführlich): Art, Gesamtbewertung,
// Bewertung je Bereich, Nachricht, Wunsch nach Rückmeldung. Landet im Moderationsbereich (Verwaltung → Feedback).
// Ohne Anmeldung wird nichts angefragt; der Server begrenzt auf 5 Bögen je Tag und prüft alles selbst.
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { de } from '../../i18n/de';
import { Page } from '../../design/components/Page';
import { Button } from '../../design/components/Button';
import { TextArea } from '../../design/components/Field';
import { Notice } from '../../design/components/Notice';
import { SegmentedControl } from '../../design/components/SegmentedControl';
import {
  FEEDBACK_AREAS,
  FEEDBACK_KINDS,
  FEEDBACK_MAX,
  cleanAreas,
  emptyFeedback,
  feedbackErrorKind,
  feedbackIssue,
  type FeedbackDraft,
  type FeedbackKind,
  type OwnFeedback,
} from '../../domain/feedback';
import { useProviders } from '../../ports/providersContext';
import { storedUserId } from '../badges/badgeStore';
import { StarRating } from './StarRating';
import styles from './Feedback.module.css';

const t = de.feedback;
const KINDS = FEEDBACK_KINDS.map((value) => ({ value, label: t.kinds[value] }));
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('de-DE', { dateStyle: 'medium', timeZone: 'Europe/Berlin' });

/** Eigene Bögen mit der Antwort der Moderation (nur Bögen, die es schon gibt) */
function Mine({ list }: { list: OwnFeedback[] }) {
  if (list.length === 0) return null;
  return (
    <section className={styles.block} aria-labelledby="fb-mine">
      <h2 id="fb-mine" className={styles.blockTitle}>
        {t.mine}
      </h2>
      <ul className={styles.mine}>
        {list.map((f) => (
          <li key={f.id} className={styles.mineItem}>
            <span className="muted">
              {t.kinds[f.kind]} · {t.sentOn(day(f.createdAt))}
            </span>
            {f.message && <p className={styles.mineText}>{f.message}</p>}
            {f.reply && (
              <div className={styles.reply}>
                <strong>{t.replyFrom}</strong>
                <p>{f.reply}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FeedbackPage() {
  const { account } = useProviders();
  const signedIn = account.enabled && !!storedUserId();
  const [draft, setDraft] = useState<FeedbackDraft>(emptyFeedback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [mine, setMine] = useState<OwnFeedback[]>([]);
  const [tick, setTick] = useState(0);
  const issue = feedbackIssue(draft);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    account
      .myFeedback()
      .then((l) => live && setMine(l))
      .catch(() => live && setMine([]));
    return () => {
      live = false;
    };
  }, [account, signedIn, tick]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (issue || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await account.submitFeedback(draft, {
        appVersion: __APP_VERSION__,
        platform: Capacitor.isNativePlatform() ? 'ios-app' : 'web',
      });
      setSent(true);
      setDraft(emptyFeedback());
      setTick((n) => n + 1);
    } catch (err) {
      setError(t.errors[feedbackErrorKind(err as Error)]);
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn)
    return (
      <Page title={t.title} back="/mehr">
        <Notice>{t.signedOut}</Notice>
        <p>
          <Link to="/mehr/konto">{t.signIn}</Link>
        </p>
      </Page>
    );

  if (sent)
    return (
      <Page title={t.title} back="/mehr">
        <div className={styles.done}>
          <Notice tone="success">{t.thanks}</Notice>
          <Button variant="secondary" onClick={() => setSent(false)}>
            {t.again}
          </Button>
          <Mine list={mine} />
        </div>
      </Page>
    );

  return (
    <Page title={t.title} back="/mehr">
      <form className={styles.form} onSubmit={(e) => void submit(e)}>
        <div className={styles.block}>
          <span className={styles.blockTitle}>{t.kindLabel}</span>
          <SegmentedControl
            label={t.kindLabel}
            options={KINDS}
            value={draft.kind}
            onChange={(kind: FeedbackKind) => setDraft({ ...draft, kind })}
          />
        </div>
        <div className={styles.block}>
          <span className={styles.blockTitle}>{t.overall}</span>
          <StarRating label={t.overall} value={draft.rating} onChange={(rating) => setDraft({ ...draft, rating })} />
        </div>
        <div className={styles.block}>
          <span className={styles.blockTitle}>{t.areasTitle}</span>
          <ul className={styles.areas}>
            {FEEDBACK_AREAS.map((a) => (
              <li key={a} className={styles.area}>
                <span>{t.areas[a]}</span>
                <StarRating
                  small
                  label={t.areas[a]}
                  value={draft.areas[a]}
                  onChange={(v) => setDraft({ ...draft, areas: cleanAreas({ ...draft.areas, [a]: v }) })}
                />
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.block}>
          <TextArea
            label={t.messageLabel}
            rows={6}
            maxLength={FEEDBACK_MAX}
            value={draft.message}
            onChange={(e) => setDraft({ ...draft, message: e.target.value })}
          />
          <span className={`muted ${styles.counter}`}>{t.counter(draft.message.length, FEEDBACK_MAX)}</span>
        </div>
        <label className={styles.replyCheck}>
          <input
            type="checkbox"
            checked={draft.wantsReply}
            onChange={(e) => setDraft({ ...draft, wantsReply: e.target.checked })}
          />
          <span>{t.wantsReply}</span>
        </label>
        <p className={`muted ${styles.meta}`}>{t.meta}</p>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" disabled={!!issue || busy}>
          {busy ? t.sending : t.send}
        </Button>
      </form>
      <Mine list={mine} />
    </Page>
  );
}
