import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Film, Heart, MessageCircle, Music, Plus, Send, Share2, Volume2, VolumeX } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { CreateMediaModal } from '../components/CreateMediaModal';
import { SafeAvatar } from '../components/SafeImage';
import { apiRequest } from '../lib/api';
import type { Reel } from '../types';

function ReelCard({ reel, muted, onToggleMute }: { reel: Reel; muted: boolean; onToggleMute: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [liked, setLiked] = useState(Boolean(reel.liked_by_me));
  const [likesCount, setLikesCount] = useState(reel.likes_count || 0);
  const [saved, setSaved] = useState(Boolean(reel.saved_by_me));
  const [viewsCount, setViewsCount] = useState(reel.views_count || 0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState(reel.reel_comments || []);
  const [commentInput, setCommentInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState('');
  const viewRecordedRef = useRef(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            el.play().catch(() => {});
            if (!viewRecordedRef.current) {
              viewRecordedRef.current = true;
              apiRequest<{ views_count: number }>(`/api/reels/${reel.id}/view`, { method: 'POST' })
                .then((r) => setViewsCount(r.views_count))
                .catch(() => {});
            }
          } else {
            el.pause();
          }
        });
      },
      { threshold: 0.65 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reel.id]);

  const toggleLike = async () => {
    const next = !liked;
    setActionError('');
    setLiked(next);
    setLikesCount((c) => (next ? c + 1 : Math.max(0, c - 1)));
    try {
      await apiRequest(`/api/reels/${reel.id}/like`, { method: next ? 'POST' : 'DELETE' });
    } catch (err: any) {
      setLiked(!next);
      setLikesCount((c) => (!next ? c + 1 : Math.max(0, c - 1)));
      setActionError(err.message || 'Could not update like');
    }
  };

  const toggleSave = async () => {
    const next = !saved;
    setActionError('');
    setSaved(next);
    try {
      await apiRequest(`/api/reels/${reel.id}/save`, { method: next ? 'POST' : 'DELETE' });
    } catch (err: any) {
      setSaved(!next);
      setActionError(err.message || 'Could not update bookmark');
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim()) return;
    setActionError('');
    try {
      const res = await apiRequest<{ comment: any }>(`/api/reels/${reel.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentInput.trim() }),
      });
      setComments((prev) => [...prev, res.comment]);
      setCommentInput('');
    } catch (err: any) {
      setActionError(err.message || 'Could not post comment');
    }
  };

  return (
    <div className="snap-start relative h-[calc(100vh-110px)] md:h-[84vh] w-full max-w-md mx-auto rounded-2xl overflow-hidden bg-black border border-zinc-800 shadow-xl">
      <video
        ref={videoRef}
        src={reel.video_url}
        poster={reel.thumbnail_url || undefined}
        controls
        loop
        playsInline
        muted={muted}
        preload="metadata"
        className="w-full h-full object-cover"
      />

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />

      <button
        onClick={onToggleMute}
        className="absolute top-4 right-4 p-2.5 rounded-full bg-black/55 text-white hover:bg-black/80"
        aria-label={muted ? 'Unmute reel' : 'Mute reel'}
      >
        {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
      </button>

      <div className="absolute right-3 bottom-20 flex flex-col items-center gap-4 text-white">
        <button onClick={toggleLike} className="flex flex-col items-center gap-1">
          <div className="p-2.5 rounded-full bg-black/50">
            <Heart className={`w-6 h-6 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
          </div>
          <span className="text-xs font-semibold">{likesCount}</span>
        </button>

        <button onClick={() => setCommentsOpen((o) => !o)} className="flex flex-col items-center gap-1">
          <div className="p-2.5 rounded-full bg-black/50">
            <MessageCircle className="w-6 h-6" />
          </div>
          <span className="text-xs font-semibold">{comments.length}</span>
        </button>

        <button onClick={toggleSave} className="flex flex-col items-center gap-1">
          <div className="p-2.5 rounded-full bg-black/50">
            <Bookmark className={`w-6 h-6 ${saved ? 'fill-amber-400 text-amber-400' : ''}`} />
          </div>
          <span className="text-xs font-semibold">Save</span>
        </button>

        <button
          onClick={async () => {
            await navigator.clipboard?.writeText(`${window.location.origin}/reels`);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
          }}
          className="flex flex-col items-center gap-1"
        >
          <div className="p-2.5 rounded-full bg-black/50">
            <Share2 className="w-6 h-6" />
          </div>
          <span className="text-xs font-semibold">{copied ? 'Copied!' : 'Share'}</span>
        </button>
      </div>

      <div className="absolute left-4 right-16 bottom-5 text-white space-y-2">
        <Link to={`/profile/${reel.author?.username || ''}`} className="inline-flex items-center gap-2 font-semibold text-sm">
          <span className="w-8 h-8 rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-xs">
            <SafeAvatar src={reel.author?.avatar_url} username={reel.author?.username} />
          </span>
          <span>@{reel.author?.username}</span>
          {reel.author?.is_verified && <span className="px-1.5 py-0.5 rounded-full bg-sky-500 text-[10px]">✓</span>}
        </Link>
        <p className="text-sm line-clamp-2">{reel.caption}</p>
        <div className="flex items-center justify-between text-xs text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5 text-indigo-400" /> {reel.audio_title}
          </span>
          <span>{viewsCount} views</span>
        </div>
      </div>

      {commentsOpen && (
        <div className="absolute inset-x-0 bottom-0 h-3/5 bg-[#12151E]/95 border-t border-zinc-800 p-4 flex flex-col z-20">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <h4 className="text-sm font-bold text-white">Comments ({comments.length})</h4>
            <button onClick={() => setCommentsOpen(false)} className="text-xs text-indigo-400 font-semibold">
              Close
            </button>
          </div>
          {actionError && <div className="text-xs text-rose-400 pt-1">{actionError}</div>}
          <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
            {comments.map((c) => (
              <div key={c.id} className="text-xs text-zinc-200">
                <span className="font-semibold mr-1.5">@{c.author?.username}</span>
                <span>{c.content}</span>
              </div>
            ))}
          </div>
          <form onSubmit={submitComment} className="flex gap-2 pt-2 border-t border-zinc-800">
            <input
              value={commentInput}
              onChange={(e) => setCommentInput(e.target.value)}
              placeholder="Add a comment..."
              className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none"
            />
            <button type="submit" className="p-2 rounded-xl ch-btn-primary">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function ReelsPage() {
  const [reels, setReels] = useState<Reel[]>([]);
  const [muted, setMuted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const loadReels = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ reels: Reel[] }>('/api/reels');
      setReels(res.reels || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load reels');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReels();
  }, []);

  return (
    <AppLayout onOpenCreate={() => setCreateOpen(true)}>
      <div className="max-w-3xl mx-auto px-4 py-4">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Film className="w-5 h-5 text-indigo-500" /> Reels
          </h1>
          <button
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2 rounded-xl ch-btn-primary text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Upload Reel
          </button>
        </div>

        {error && (
          <div className="p-3 mb-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-[75vh] max-w-md mx-auto rounded-2xl ch-glass animate-pulse" />
        ) : reels.length === 0 ? (
          <div className="p-12 rounded-2xl ch-glass text-center space-y-3">
            <Film className="w-10 h-10 mx-auto text-indigo-500" />
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">No Reels published yet</h3>
            <p className="text-sm text-slate-500 dark:text-zinc-400">Upload a short vertical video to start the Reels feed.</p>
            <button onClick={() => setCreateOpen(true)} className="px-5 py-2.5 rounded-xl ch-btn-primary text-sm font-semibold">
              Create First Reel
            </button>
          </div>
        ) : (
          <div className="h-[calc(100vh-110px)] md:h-[84vh] overflow-y-auto snap-y snap-mandatory space-y-6">
            {reels.map((reel) => (
              <ReelCard key={reel.id} reel={reel} muted={muted} onToggleMute={() => setMuted((m) => !m)} />
            ))}
          </div>
        )}
      </div>

      <CreateMediaModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={loadReels} />
    </AppLayout>
  );
}
