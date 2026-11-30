// Admin → Verwaltung: Werkzeuge (Systemnachrichten, Regeln, Namen, Protokoll, Statistik, Rollen, Einsprüche).
import { useEffect, useState } from 'react';
import { de } from '../../../i18n/de';
import { Page, Section } from '../../../design/components/Page';
import { ListLink } from '../../../design/components/ListLink';
import {
  ChartIcon,
  ExitIcon,
  FeedIcon,
  LockIcon,
  MailIcon,
  ParagraphIcon,
  ShieldIcon,
  UserIcon,
} from '../../../design/icons';
import { useProviders } from '../../../ports/providersContext';
import { ADMIN_BASE } from './adminPaths';
import pageStyles from '../../../design/components/Page.module.css';

const t = de.modAdmin.settings;

export function AdminSettingsPage() {
  const { account } = useProviders();
  const [openFeedback, setOpenFeedback] = useState(0);
  useEffect(() => {
    let live = true;
    void account.modFeedbackOpenCount().then((n) => live && setOpenFeedback(n ?? 0));
    return () => {
      live = false;
    };
  }, [account]);
  return (
    <Page title={t.title}>
      <Section title={t.tools}>
        <div className={pageStyles.card}>
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/nachrichten`}
            icon={<MailIcon />}
            title={t.messages}
            hint={t.messagesHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/regeln`}
            icon={<ParagraphIcon />}
            title={t.rules}
            hint={t.rulesHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/namen`}
            icon={<LockIcon />}
            title={t.names}
            hint={t.namesHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/protokoll`}
            icon={<ShieldIcon />}
            title={t.log}
            hint={t.logHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/statistik`}
            icon={<ChartIcon />}
            title={t.stats}
            hint={t.statsHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/rollen`}
            icon={<UserIcon />}
            title={t.roles}
            hint={t.rolesHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/einsprueche`}
            icon={<FeedIcon />}
            title={t.appeals}
            hint={t.appealsHint}
          />
          <ListLink
            to={`${ADMIN_BASE}/verwaltung/feedback`}
            icon={<MailIcon />}
            title={t.feedback}
            hint={t.feedbackHint(openFeedback)}
          />
        </div>
      </Section>
      <div className={pageStyles.card}>
        <ListLink to="/mehr" icon={<ExitIcon />} title={t.leave} />
      </div>
    </Page>
  );
}
