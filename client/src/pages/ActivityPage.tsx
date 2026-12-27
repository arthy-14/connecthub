import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Bookmark, Film, FolderPlus, Sparkles, Trash2, TrendingUp } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { SafeMediaImage } from '../components/SafeImage';
import { apiRequest } from '../lib/api';

export function ActivityPage() {
  const [data, setData] = useState<any>(null);
  const [collections, setCollections] = useState<any[]>([]);
  const [collectionName, setCollectionName] = useState('');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [actRes, colRes] = await Promise.all([
        apiRequest<any>('/api/settings/activity').catch((err) => {
          setError(err.message || 'Unable to load activity');
          return null;
        }),
        apiRequest<{ collections: any[] }>('/api/settings/collections').catch((err) => {
          setError((prev) => prev || err.message || 'Unable to load collections');
          return { collections: [] };
        }),
      ]);
      if (actRes) setData(actRes);
      setCollections(colRes.collections || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const createCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectionName.trim()) return;
    setError('');
    try {
      await apiRequest('/api/settings/collections', {
        method: 'POST',
        body: JSON.stringify({ name: collectionName.trim() }),
      });
      setCollectionName('');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const deleteCollection = async (id: string) => {
    try {
      await apiRequest(`/api/settings/collections/${id}`, { method: 'DELETE' });
      if (selectedCollectionId === id) setSelectedCollectionId('all');
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to delete collection');
    }
  };

  const assignToCollection = async (savedId: string, collectionId: string) => {
    try {
      await apiRequest(`/api/settings/saved/${savedId}`, {
        method: 'PATCH',
        body: JSON.stringify({ collection_id: collectionId || null }),
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to move saved item');
    }
  };

  const unsaveItem = async (item: any) => {
    try {
      if (item.post_id) {
        await apiRequest(`/api/posts/${item.post_id}/save`, { method: 'DELETE' });
      } else if (item.reel_id) {
        await apiRequest(`/api/reels/${item.reel_id}/save`, { method: 'DELETE' });
      }
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to remove saved item');
    }
  };

  const savedItems: any[] = (data?.savedItems || []).filter((item: any) =>
    selectedCollectionId === 'all' ? true : item.collection_id === selectedCollectionId
  );

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        <h1 className="text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <Activity className="w-6 h-6 text-indigo-500" /> Activity &amp; Saved
        </h1>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl ch-glass animate-pulse" />
            ))}
          </div>
        ) : (
          data && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { label: 'Posts & Reels', value: (data.summary.postsCount || 0) + (data.summary.reelsCount || 0) },
                { label: 'Likes Received', value: data.summary.totalLikesReceived || 0 },
                { label: 'Total Views', value: data.summary.totalViews || 0 },
                { label: 'Calls Initiated', value: data.summary.callsInitiated || 0 },
              ].map((card) => (
                <div key={card.label} className="p-5 rounded-2xl ch-glass">
                  <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">{card.value}</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400 mt-1 font-medium">{card.label}</div>
                </div>
              ))}
            </div>
          )
        )}

        {/* Saved Collections */}
        <section className="p-6 rounded-2xl ch-glass space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              <Bookmark className="w-5 h-5 text-amber-500" /> Saved Collections
            </h2>
            <form onSubmit={createCollection} className="flex gap-2">
              <input
                value={collectionName}
                onChange={(e) => setCollectionName(e.target.value)}
                placeholder="New collection name..."
                className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-xl ch-btn-primary text-xs font-semibold flex items-center gap-1">
                <FolderPlus className="w-4 h-4" /> Create
              </button>
            </form>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSelectedCollectionId('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                selectedCollectionId === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800'
              }`}
            >
              All Saved ({data?.savedItems?.length || 0})
            </button>
            {collections.map((c) => (
              <div
                key={c.id}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  selectedCollectionId === c.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800'
                }`}
              >
                <button onClick={() => setSelectedCollectionId(c.id)}>{c.name}</button>
                <button onClick={() => deleteCollection(c.id)} className="text-rose-400 hover:text-rose-300" title="Delete collection">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Saved Posts & Reels Grid */}
          {savedItems.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-zinc-400">
              No saved posts or reels in this view yet. Bookmark any post or reel to see it here.
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {savedItems.map((item: any) => {
                const isReel = Boolean(item.reel);
                const target = item.reel || item.post;
                if (!target) return null;
                const media = isReel ? { url: target.video_url, type: 'video' } : target.media_urls?.[0];
                return (
                  <div
                    key={item.id}
                    className="rounded-xl overflow-hidden bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex flex-col"
                  >
                    <div className="h-40 bg-black relative flex items-center justify-center overflow-hidden">
                      {isReel ? (
                        <>
                          <video
                            src={target.video_url}
                            poster={target.thumbnail_url || undefined}
                            muted
                            preload="metadata"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold flex items-center gap-1">
                            <Film className="w-3 h-3" /> Reel
                          </span>
                        </>
                      ) : media?.type === 'video' ? (
                        <video src={media.url} muted preload="metadata" className="w-full h-full object-cover" />
                      ) : (
                        <SafeMediaImage src={media?.url} alt={target.caption} className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        <Link
                          to={isReel ? '/reels' : `/profile/${target.author?.username || ''}`}
                          className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          @{target.author?.username || 'creator'}
                        </Link>
                        <p className="text-xs text-slate-700 dark:text-zinc-300 line-clamp-2 mt-0.5">
                          {target.caption || 'Saved item'}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
                        <select
                          value={item.collection_id || ''}
                          onChange={(e) => assignToCollection(item.id, e.target.value)}
                          className="text-[11px] px-2 py-1 rounded-lg bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 max-w-[140px]"
                        >
                          <option value="">No collection</option>
                          {collections.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => unsaveItem(item)}
                          className="text-[11px] font-semibold text-rose-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Story Reactions Activity */}
        <section className="p-6 rounded-2xl ch-glass space-y-3">
          <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Sparkles className="w-5 h-5 text-indigo-500" /> Your Story Reactions
          </h2>
          {!data?.storyReactions?.length ? (
            <p className="text-sm text-slate-500 dark:text-zinc-400">Your reactions to friends&apos; stories will appear here.</p>
          ) : (
            <div className="space-y-2">
              {data.storyReactions.map((sr: any) => (
                <div
                  key={sr.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between text-sm"
                >
                  <span className="truncate text-slate-700 dark:text-zinc-300">
                    Reacted <strong className="mx-1">{sr.reaction}</strong> to story: {sr.story?.caption || 'Story'}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                    {new Date(sr.viewed_at).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Post Analytics */}
        <section className="p-6 rounded-2xl ch-glass space-y-4">
          <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <TrendingUp className="w-5 h-5 text-indigo-500" /> Post Performance
          </h2>
          {!data?.postAnalytics?.length ? (
            <p className="text-sm text-slate-500 dark:text-zinc-400">Publish posts to view engagement analytics here.</p>
          ) : (
            <div className="space-y-2.5">
              {data.postAnalytics.map((p: any) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-4 text-sm"
                >
                  <span className="truncate text-slate-800 dark:text-zinc-200">{p.caption || 'Untitled post'}</span>
                  <div className="flex gap-4 text-xs font-semibold shrink-0 text-slate-600 dark:text-zinc-400">
                    <span>♥ {p.likes_count}</span>
                    <span>💬 {p.comments_count}</span>
                    <span>↗ {p.shares_count}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
