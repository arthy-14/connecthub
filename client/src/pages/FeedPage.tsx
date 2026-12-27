import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Flame, Plus, Sparkles, TrendingUp, Users } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { CreateMediaModal } from '../components/CreateMediaModal';
import { PostCard } from '../components/PostCard';
import { SafeAvatar } from '../components/SafeImage';
import { StoryViewerModal } from '../components/StoryViewerModal';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { Post, StoryGroup } from '../types';

export function FeedPage() {
  const { profile } = useAuth();
  const [scope, setScope] = useState<'all' | 'following'>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [trending, setTrending] = useState<Post[]>([]);
  const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [storyViewerIdx, setStoryViewerIdx] = useState<number | null>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [feedRes, storiesRes, trendRes] = await Promise.all([
        apiRequest<{ posts: Post[] }>(`/api/posts/feed?scope=${scope}`),
        apiRequest<{ storyGroups: StoryGroup[] }>('/api/stories'),
        apiRequest<{ posts: Post[] }>('/api/posts/trending'),
      ]);
      setPosts(feedRes.posts || []);
      setStoryGroups(storiesRes.storyGroups || []);
      setTrending((trendRes.posts || []).slice(0, 5));
    } catch (err: any) {
      setError(err.message || 'Unable to load feed.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  // Realtime post interaction listener with clean teardown
  useEffect(() => {
    if (!supabase) return;
    const ch = supabase
      .channel('feed-realtime-updates')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, () => {
        loadFeed();
      })
      .subscribe();

    return () => {
      supabase?.removeChannel(ch);
    };
  }, [loadFeed]);

  return (
    <AppLayout onOpenCreate={() => setCreateOpen(true)}>
      <div className="max-w-6xl mx-auto px-4 py-6 grid lg:grid-cols-12 gap-6">
        {/* Main Feed Column */}
        <div className="lg:col-span-8 space-y-5">
          {/* Stories Tray */}
          <section className="p-4 rounded-2xl ch-glass">
            <div className="flex items-center gap-4 overflow-x-auto pb-1">
              <button
                onClick={() => setCreateOpen(true)}
                className="flex flex-col items-center gap-1.5 shrink-0 group"
              >
                <div className="w-16 h-16 rounded-full border-2 border-dashed border-slate-300 dark:border-zinc-700 flex items-center justify-center bg-slate-50 dark:bg-zinc-900 group-hover:border-indigo-500 transition">
                  <Plus className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">Add Story</span>
              </button>

              {storyGroups.map((group, idx) => {
                const previewStory = group.stories[0];
                return (
                  <button
                    key={group.user.id}
                    onClick={() => setStoryViewerIdx(idx)}
                    className="flex flex-col items-center gap-1.5 shrink-0 group"
                  >
                    <div className="relative">
                      <div
                        className={`w-16 h-16 rounded-full p-0.5 transition-transform group-hover:scale-105 ${
                          group.hasCloseFriends
                            ? 'ch-story-ring-close'
                            : group.hasUnviewed
                            ? 'ch-story-ring'
                            : 'bg-slate-300 dark:bg-zinc-700'
                        }`}
                      >
                        <div className="w-full h-full rounded-full bg-slate-900 overflow-hidden flex items-center justify-center text-sm font-bold text-white border-2 border-white dark:border-[#12151E]">
                          <SafeAvatar src={group.user.avatar_url} username={group.user.username} />
                        </div>
                      </div>
                      {previewStory?.media_type === 'image' && previewStory.media_url && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full overflow-hidden border-2 border-white dark:border-[#12151E] bg-slate-900 shadow">
                          <img src={previewStory.media_url} alt="" className="w-full h-full object-cover" />
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-medium max-w-[70px] truncate text-slate-700 dark:text-zinc-300">
                      @{group.user.username}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Feed Filter */}
          <div className="flex items-center justify-between">
            <div className="inline-flex p-1 rounded-xl ch-glass">
              <button
                onClick={() => setScope('all')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  scope === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" /> For You
              </button>
              <button
                onClick={() => setScope('following')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  scope === 'following' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <Users className="w-3.5 h-3.5" /> Following
              </button>
            </div>

            <button onClick={() => setCreateOpen(true)} className="px-4 py-2 rounded-xl ch-btn-primary text-xs font-semibold">
              + New Post
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Posts Feed */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="h-80 rounded-2xl ch-glass animate-pulse" />
              ))}
            </div>
          ) : posts.length === 0 ? (
            <div className="p-10 rounded-2xl ch-glass text-center space-y-3">
              <Flame className="w-10 h-10 mx-auto text-indigo-500" />
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">No posts in your feed yet</h3>
              <p className="text-sm text-slate-500 dark:text-zinc-400">
                Share your first photo or video post, or explore creators to follow.
              </p>
              <div className="flex justify-center gap-3 pt-2">
                <button onClick={() => setCreateOpen(true)} className="px-5 py-2.5 rounded-xl ch-btn-primary text-sm font-semibold">
                  Create First Post
                </button>
                <Link to="/explore" className="px-5 py-2.5 rounded-xl ch-glass text-sm font-semibold">
                  Explore Creators
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onUpdated={(updated) => {
                    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                    setTrending((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
                  }}
                  onDeleted={(id) => {
                    setPosts((prev) => prev.filter((p) => p.id !== id));
                    setTrending((prev) => prev.filter((p) => p.id !== id));
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Right Sidebar */}
        <aside className="hidden lg:block lg:col-span-4 space-y-5">
          {profile && (
            <div className="p-5 rounded-2xl ch-glass space-y-3">
              <Link to={`/profile/${profile.username}`} className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full border border-slate-200 dark:border-zinc-700 bg-slate-900 overflow-hidden flex items-center justify-center font-bold text-white">
                  {profile.avatar_url ? (
                    <img src={profile.avatar_url} alt={profile.username} className="w-full h-full object-cover" />
                  ) : (
                    profile.username.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">@{profile.username}</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">{profile.full_name}</div>
                </div>
              </Link>
              <p className="text-xs text-slate-500 dark:text-zinc-400 line-clamp-2">
                {profile.bio || 'Add a bio from your Profile page.'}
              </p>
            </div>
          )}

          <div className="p-5 rounded-2xl ch-glass space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
                <TrendingUp className="w-4 h-4 text-indigo-500" />
                <span>Trending Posts</span>
              </h3>
              <Link to="/explore" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                See all
              </Link>
            </div>
            {trending.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400">Trending posts will appear as activity grows.</p>
            ) : (
              <div className="space-y-2">
                {trending.map((t) => (
                  <Link
                    key={t.id}
                    to={`/profile/${t.author?.username || ''}`}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800/60 transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate text-slate-900 dark:text-zinc-100">@{t.author?.username}</div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">{t.caption || 'Media post'}</div>
                    </div>
                    <span className="text-xs font-semibold text-rose-500 shrink-0">♥ {t.likes_count}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      <CreateMediaModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={loadFeed} />
      {storyViewerIdx !== null && (
        <StoryViewerModal
          groups={storyGroups}
          initialGroupIndex={storyViewerIdx}
          onClose={() => setStoryViewerIdx(null)}
          onRefresh={loadFeed}
        />
      )}
    </AppLayout>
  );
}
