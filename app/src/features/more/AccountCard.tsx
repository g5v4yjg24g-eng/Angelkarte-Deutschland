// Visitenkarte ganz oben unter Mehr (Wunsch Nutzer 2026-12-30): zeigt das angemeldete Konto, Antippen öffnet die
// Kontoeinstellungen. Ohne gespeicherte Anmeldung wird nichts angefragt; die Seite zeigt dann die Zeile „Konto“.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { de } from '../../i18n/de';
import { VisitCard } from '../../design/components/VisitCard';
import { MailIcon } from '../../design/icons';
import { useProviders } from '../../ports/providersContext';
import type { AccountUser } from '../../ports/account';
import type { Profile } from '../../domain/account';
import { FounderBadge } from '../badges/FounderBadge';
import { useMyBadges } from '../badges/badgeStore';
import { Avatar } from '../profile/Avatar';
import { useProfile } from '../profile/usePhoto';
import styles from './AccountCard.module.css';

const t = de.account;

export function AccountCard({ onShown }: { onShown?: (shown: boolean) => void }) {
  const { account } = useProviders();
  const [state, setState] = useState<{ user: AccountUser; profile: Profile } | null>(null);
  const localProfile = useProfile();
  const founder = useMyBadges(state?.user.id).includes('founder');

  useEffect(() => {
    if (!account.enabled) return;
    let live = true;
    void (async () => {
      try {
        const user = await account.currentUser();
        if (!user) return;
        const profile = await account.getProfile();
        if (live && profile) {
          setState({ user, profile });
          onShown?.(true);
        }
      } catch {
        /* ohne Netz bleibt die Zeile „Konto“ */
      }
    })();
    return () => {
      live = false;
    };
  }, [account, onShown]);

  if (!state) return null;
  const { user, profile } = state;
  return (
    <Link to="/mehr/konto" className={styles.link} aria-label={`${t.detailsTitle}: ${profile.displayName}`}>
      <VisitCard
        label={t.detailsTitle}
        avatar={<Avatar photoId={localProfile?.avatarPhotoId} size={76} />}
        name={profile.displayName}
        badge={founder ? <FounderBadge variant="full" /> : undefined}
        handle={t.usernameShown(profile.username)}
        detail={
          <span className={`muted ${styles.mail}`}>
            <MailIcon size={16} />
            {user.email}
          </span>
        }
        status={{ label: t.statusActive, tone: 'success' }}
      />
    </Link>
  );
}
