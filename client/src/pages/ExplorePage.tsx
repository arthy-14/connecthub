import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Compass, Film, Hash, Search, UserPlus } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { SafeAvatar, SafeMediaImage } from '../components/SafeImage';
import { apiRequest } from '../lib/api';
import type { Post, Profile, Reel } from '../types';

export function ExplorePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTag = searchParams.get('tag') || '';
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState(initialTag);
  const [users, setUsers] = useState<Profile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reels, setReels] = useState<Reel[]>([]);
  const [hashtags, setHashtags] = useState<Array<{ tag: string; score: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        if (activeTag) params.set('tag', activeTag);
        const res = await apiRequest<{
          users: Profile[];
          posts: Post[];
          reels: Reel[];
          trendingHashtags: Array<{ tag: string; score: number }>;
        }>(`/api/explore?${params.toString()}`);
        setUsers(res.users || []);
        setPosts(res.posts || []);
        setReels(res.reels || []);
        setHashtags(res.trendingHashtags || []);
      } catch (err: any) {
        setError(err.message || 'Unable to load Explore');
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, activeTag]);

  const selectTag = (tag: string) => {
    const next = activeTag === tag ? '' : tag;
    setActiveTag(next);
    if (next) setSearchParams({ tag: next });
    else setSearchParams({});
  };

  return (
    <AppLayout>
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h1 className="text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Compass className="w-6 h-6 text-indigo-500" /> Explore
          </h1>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search users, posts, #hashtags..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl ch-glass text-sm focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-300 text-sm">{error}</div>
        )}

        {/* Trending Hashtags */}
        {hashtags.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {hashtags.map((h) => (
              <button
                key={h.tag}
                onClick={() => selectTag(h.tag)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 flex items-center gap-1 transition ${
                  activeTag === h.tag
                    ? 'bg-indigo-600 text-white'
                    : 'ch-glass text-indigo-600 dark:text-indigo-400 hover:border-indigo-500'
                }`}
              >
                <Hash className="w-3.5 h-3.5" />
                <span>{h.tag}</span>
              </button>
            ))}
          </div>
        )}

        {/* Suggested Creators */}
        {users.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-indigo-500" /> Creators
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
              {users.slice(0, 10).map((u) => (
                <Link
                  key={u.id}
                  to={`/profile/${u.username}`}
                  className="p-4 rounded-2xl ch-glass hover:border-indigo-500/50 transition flex flex-col items-center text-center gap-2"
                >
                  <div className="w-14 h-14 rounded-full bg-slate-800 text-white overflow-hidden flex items-center justify-center font-bold">
                    <SafeAvatar src={u.avatar_url} username={u.username} />
                  </div>
                  <div className="min-w-0 w-full">
                    <div className="font-semibold text-xs truncate text-slate-900 dark:text-white">@{u.username}</div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{u.full_name}</div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Popular Reels */}
        {reels.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-2">
              <Film className="w-4 h-4 text-indigo-500" /> Popular Reels
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {reels.slice(0, 4).map((r) => (
                <Link
                  key={r.id}
                  to="/reels"
                  className="relative aspect-[9/14] rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-zinc-800 group"
                >
                  <video
                    src={r.video_url}
                    poster={r.thumbnail_url || undefined}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 to-transparent text-white">
                    <div className="text-xs font-semibold">@{r.author?.username}</div>
                    <div className="text-[11px] text-zinc-300">
                      {r.views_count} views • ♥ {r.likes_count}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Trending Posts Grid */}
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            {activeTag ? `Posts tagged #${activeTag}` : 'Recommended & Trending Posts'}
          </h2>
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="aspect-square rounded-xl ch-glass animate-pulse" />
              ))}
            </div>
          ) : posts.length === 0 ? (
            <div className="p-8 rounded-2xl ch-glass text-center text-sm text-slate-500 dark:text-zinc-400">
              No matching posts found.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {posts.map((post) => {
                const firstMedia = post.media_urls?.[0];
                return (
                  <Link
                    key={post.id}
                    to={`/profile/${post.author?.username || ''}`}
                    className="relative aspect-square rounded-xl overflow-hidden ch-glass group"
                  >
                    {firstMedia?.type === 'video' ? (
                      <video src={firstMedia.url} muted preload="metadata" className="w-full h-full object-cover" />
                    ) : (
                      <SafeMediaImage src={firstMedia?.url} alt={post.caption} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-4 text-white font-semibold text-sm">
                      <span>♥ {post.likes_count}</span>
                      <span>💬 {post.comments_count}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
