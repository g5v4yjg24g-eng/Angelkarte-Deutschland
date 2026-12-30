// Profil: Reiter „Beiträge | Markiert“ (Wunsch Nutzer 2026-12-29, Profil-Idee 1) und das Raster der Beiträge, in denen
// die Person markiert ist. Eigene Fotos bleiben so klar von markierten getrennt; auf markierten steht der Name.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { de } from '../../i18n/de';
import { Button } from '../../design/components/Button';
import { LoadingImage } from '../../design/components/LoadingImage';
import { EmptyState } from '../../design/components/EmptyState';
import { Notice } from '../../design/components/Notice';
import { GridIcon, ImagesIcon, TagPersonIcon } from '../../design/icons';
import type { FeedPost } from '../../domain/feed';
import { userPostsLink } from './userPostsLink';
import { useProviders } from '../../ports/providersContext';
import tg from './Tags.module.css';
import styles from './Profile.module.css';

const t = de.profile.tags;

export function ProfileTabs({ active, postsTo, taggedTo }: { active: 'posts' | 'tagged'; postsTo: string; taggedTo: string }) {
  return (
    <nav className={tg.tabs} aria-label={t.tabsLabel}>
      <Link to={postsTo} replace className={tg.tab} aria-current={active === 'posts' ? 'page' : undefined} aria-label={t.tabPosts}>
        <GridIcon size={24} />
      </Link>
      <Link to={taggedTo} replace className={tg.tab} aria-current={active === 'tagged' ? 'page' : undefined} aria-label={t.tabTagged}>
        <TagPersonIcon size={24} />
      </Link>
    </nav>
  );
}

type State = { posts: FeedPost[]; more: boolean; loading: boolean; error: boolean; loaded: boolean };

export function TaggedGrid({ userId, own }: { userId: string; own: boolean }) {
  const { account } = useProviders();
  const [state, setState] = useState<State>({ posts: [], more: false, loading: true, error: false, loaded: false });
  const last = state.posts[state.posts.length - 1]?.createdAt;

  const fetchPage = useCallback(
    (before?: string) =>
      account
        .taggedPosts(userId, before)
        .then((page) =>
          setState((s) => {
            const have = new Set(s.posts.map((p) => p.id));
            return {
              posts: [...s.posts, ...page.filter((p) => !have.has(p.id))],
              more: page.length >= 20,
              loading: false,
              error: false,
              loaded: true,
            };
          }),
        )
        .catch(() => setState((s) => ({ ...s, loading: false, error: true, loaded: true }))),
    [account, userId],
  );
  // Seitenwechsel zu einer anderen Person: die Ansicht wird über `key` neu aufgebaut
  useEffect(() => {
    void fetchPage();
  }, [fetchPage]);
  const loadMore = () => {
    setState((s) => ({ ...s, loading: true, error: false }));
    void fetchPage(last);
  };

  if (!state.loaded) return <p className={`muted ${tg.loadingBox}`}>{de.profile.loading}</p>;
  if (!state.posts.length)
    return state.error ? (
      <Notice tone="error">{de.profile.tagsLoadError}</Notice>
    ) : (
      <EmptyState icon={<TagPersonIcon size={32} />} title={t.tabTagged}>
        {own ? t.emptyOwn : t.emptyOther}
      </EmptyState>
    );
  return (
    <>
      <ul className={styles.grid} aria-label={t.tabTagged}>
        {state.posts.map((p) => (
          <li key={p.id}>
            <Link to={userPostsLink(p.username, p)} className={styles.tile} aria-label={t.tileLabel(p.displayName)}>
              {p.photoUrls[0] && <LoadingImage small src={p.photoUrls[0]} alt="" loading="lazy" decoding="async" />}
              {p.photoPaths.length > 1 && (
                <span className={styles.multi} title={de.profile.multiPhoto}>
                  <ImagesIcon size={18} />
                </span>
              )}
              <span className={tg.posterName}>{p.displayName}</span>
            </Link>
          </li>
        ))}
      </ul>
      {state.error && <Notice tone="error">{de.profile.tagsLoadError}</Notice>}
      {state.more && (
        <Button variant="secondary" disabled={state.loading} onClick={loadMore}>
          {t.loadMore}
        </Button>
      )}
    </>
  );
}
