import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { Post, PostComment } from '../types';
import { SafeAvatar, SafeMediaImage } from './SafeImage';

export function PostCard({
  post,
  onUpdated,
  onDeleted,
}: {
  post: Post;
  onUpdated?: (post: Post) => void;
  onDeleted?: (postId: string) => void;
}) {
  const { user } = useAuth();
  const [mediaIdx, setMediaIdx] = useState(0);
  const [liked, setLiked] = useState(Boolean(post.liked_by_me));
  const [likesCount, setLikesCount] = useState(post.likes_count || 0);
  const [saved, setSaved] = useState(Boolean(post.saved_by_me));
  const [sharesCount, setSharesCount] = useState(post.shares_count || 0);
  const [comments, setComments] = useState<PostComment[]>(post.comments || []);
  const [commentText, setCommentText] = useState('');
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editCaption, setEditCaption] = useState(post.caption);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isOwner = user?.id === post.user_id;
  const mediaList = post.media_urls || [];
  const currentMedia = mediaList[mediaIdx];

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 2600);
  };

  const toggleLike = async () => {
    const next = !liked;
    setLiked(next);
    setLikesCount((c) => (next ? c + 1 : Math.max(0, c - 1)));
    try {
      await apiRequest(`/api/posts/${post.id}/like`, { method: next ? 'POST' : 'DELETE' });
    } catch {
      setLiked(!next);
      setLikesCount((c) => (!next ? c + 1 : Math.max(0, c - 1)));
    }
  };

  const toggleSave = async () => {
    const next = !saved;
    setSaved(next);
    try {
      await apiRequest(`/api/posts/${post.id}/save`, { method: next ? 'POST' : 'DELETE' });
      showNotice('ok', next ? 'Saved to bookmarks' : 'Removed from bookmarks');
    } catch {
      setSaved(!next);
    }
  };

  const handleShare = async () => {
    try {
      const res = await apiRequest<{ shares_count: number }>(`/api/posts/${post.id}/share`, { method: 'POST' });
      setSharesCount(res.shares_count);
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${window.location.origin}/profile/${post.author?.username || ''}`);
      }
      showNotice('ok', 'Link copied to clipboard');
    } catch (err: any) {
      showNotice('err', err.message || 'Share failed');
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      const res = await apiRequest<{ comment: PostComment }>(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentText.trim() }),
      });
      setComments((prev) => [...prev, res.comment]);
      setCommentText('');
    } catch (err: any) {
      showNotice('err', err.message || 'Could not post comment');
    }
  };

  const deleteComment = async (commentId: string) => {
    try {
      await apiRequest(`/api/posts/comments/${commentId}`, { method: 'DELETE' });
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err: any) {
      showNotice('err', err.message || 'Could not delete comment');
    }
  };

  const submitReply = async (commentId: string) => {
    if (!replyText.trim()) return;
    try {
      const res = await apiRequest<{ reply: any }>(`/api/posts/comments/${commentId}/replies`, {
        method: 'POST',
        body: JSON.stringify({ content: replyText.trim() }),
      });
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, comment_replies: [...(c.comment_replies || []), res.reply] } : c
        )
      );
      setReplyTargetId(null);
      setReplyText('');
    } catch (err: any) {
      showNotice('err', err.message || 'Could not post reply');
    }
  };

  const saveEdit = async () => {
    try {
      const res = await apiRequest<{ post: Post }>(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ caption: editCaption }),
      });
      setEditing(false);
      onUpdated?.({ ...post, ...res.post });
      showNotice('ok', 'Post updated');
    } catch (err: any) {
      showNotice('err', err.message || 'Update failed');
    }
  };

  const handleDelete = async () => {
    try {
      await apiRequest(`/api/posts/${post.id}`, { method: 'DELETE' });
      onDeleted?.(post.id);
    } catch (err: any) {
      showNotice('err', err.message || 'Delete failed');
    }
  };

  const handleReport = async () => {
    setMenuOpen(false);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          target_type: 'post',
          target_id: post.id,
          reason: 'Inappropriate or spam content',
        }),
      });
      showNotice('ok', 'Report submitted to moderators.');
    } catch (err: any) {
      showNotice('err', err.message || 'Failed to report');
    }
  };

  return (
    <article className="rounded-2xl ch-glass overflow-hidden">
      {/* Header */}
      <div className="p-4 flex items-center justify-between">
        <Link to={`/profile/${post.author?.username || ''}`} className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full p-0.5 ch-story-ring">
            <div className="w-full h-full rounded-full bg-slate-900 overflow-hidden flex items-center justify-center text-xs font-bold text-white">
              <SafeAvatar src={post.author?.avatar_url} username={post.author?.username} />
            </div>
          </div>
          <div>
            <div className="font-semibold text-sm flex items-center gap-1.5 text-slate-900 dark:text-white">
              <span>@{post.author?.username}</span>
              {post.author?.is_verified && (
                <span className="px-1.5 py-0.5 rounded-full bg-sky-500 text-[10px] text-white font-bold">✓</span>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {post.location ? `${post.location} • ` : ''}
              {new Date(post.created_at).toLocaleDateString()}
            </div>
          </div>
        </Link>

        <div className="relative">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            aria-label="Post options"
          >
            <MoreHorizontal className="w-5 h-5 text-slate-500 dark:text-zinc-400" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 mt-1 w-44 rounded-xl ch-glass p-1.5 shadow-lg z-20 space-y-1">
              {isOwner ? (
                <>
                  <button
                    onClick={() => {
                      setEditing(true);
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-2"
                  >
                    <Edit3 className="w-4 h-4" /> Edit Caption
                  </button>
                  <button
                    onClick={handleDelete}
                    className="w-full px-3 py-2 rounded-lg text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Post
                  </button>
                </>
              ) : (
                <button
                  onClick={handleReport}
                  className="w-full px-3 py-2 rounded-lg text-left text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-2"
                >
                  <Flag className="w-4 h-4" /> Report Post
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Media Carousel */}
      {currentMedia && (
        <div className="relative bg-black max-h-[540px] flex items-center justify-center overflow-hidden">
          {currentMedia.type === 'video' ? (
            <video src={currentMedia.url} controls playsInline preload="metadata" className="w-full max-h-[540px] object-contain" />
          ) : (
            <div onDoubleClick={toggleLike} className="w-full max-h-[540px]">
              <SafeMediaImage
                src={currentMedia.url}
                alt={post.caption || 'Post media'}
                className="w-full max-h-[540px] object-cover"
              />
            </div>
          )}

          {mediaList.length > 1 && (
            <>
              {mediaIdx > 0 && (
                <button
                  onClick={() => setMediaIdx((i) => i - 1)}
                  className="absolute left-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
              {mediaIdx < mediaList.length - 1 && (
                <button
                  onClick={() => setMediaIdx((i) => i + 1)}
                  className="absolute right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
              <div className="absolute bottom-3 flex gap-1.5">
                {mediaList.map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 rounded-full transition-all ${
                      i === mediaIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/50'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Actions & Caption */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button onClick={toggleLike} className="inline-flex items-center gap-1.5 text-sm font-semibold transition">
              <Heart className={`w-5 h-5 transition ${liked ? 'fill-rose-600 text-rose-600' : 'text-slate-600 dark:text-zinc-300 hover:text-rose-500'}`} />
              <span>{likesCount}</span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-zinc-300">
              <MessageCircle className="w-5 h-5" />
              <span>{comments.length}</span>
            </span>
            <button onClick={handleShare} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-zinc-300 hover:text-indigo-500">
              <Share2 className="w-5 h-5" />
              <span>{sharesCount}</span>
            </button>
          </div>

          <button onClick={toggleSave} aria-label="Bookmark post">
            <Bookmark className={`w-5 h-5 transition ${saved ? 'fill-amber-500 text-amber-500' : 'text-slate-600 dark:text-zinc-300 hover:text-amber-500'}`} />
          </button>
        </div>

        {notice && (
          <div className={`text-xs font-medium ${notice.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {notice.text}
          </div>
        )}

        {editing ? (
          <div className="space-y-2">
            <textarea
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm"
            />
            <div className="flex gap-2">
              <button onClick={saveEdit} className="px-3.5 py-1.5 rounded-lg ch-btn-primary text-xs font-semibold">
                Save
              </button>
              <button onClick={() => setEditing(false)} className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs font-semibold">
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-slate-800 dark:text-zinc-200">
            <Link to={`/profile/${post.author?.username || ''}`} className="font-semibold mr-2">
              @{post.author?.username}
            </Link>
            <span>{post.caption}</span>
          </p>
        )}

        {post.hashtags && post.hashtags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {post.hashtags.map((tag) => (
              <Link
                key={tag}
                to={`/explore?tag=${encodeURIComponent(tag)}`}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                #{tag}
              </Link>
            ))}
          </div>
        )}

        {/* Comments & Replies */}
        {comments.length > 0 && (
          <div className="space-y-2 pt-1 max-h-48 overflow-y-auto">
            {comments.map((comment) => {
              const canDeleteComment = comment.user_id === user?.id || isOwner;
              return (
                <div key={comment.id} className="space-y-1">
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold mr-1.5 text-slate-900 dark:text-zinc-100">
                        @{comment.author?.username || 'user'}
                      </span>
                      <span className="text-slate-600 dark:text-zinc-300">{comment.content}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => setReplyTargetId(replyTargetId === comment.id ? null : comment.id)}
                        className="text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Reply
                      </button>
                      {canDeleteComment && (
                        <button
                          onClick={() => deleteComment(comment.id)}
                          className="text-rose-500 hover:underline"
                          title="Delete comment"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>

                  {comment.comment_replies?.map((r) => (
                    <div key={r.id} className="pl-3.5 border-l border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                      <span className="font-semibold text-slate-800 dark:text-zinc-200 mr-1.5">@{r.author?.username}</span>
                      <span>{r.content}</span>
                    </div>
                  ))}

                  {replyTargetId === comment.id && (
                    <div className="pl-3.5 flex gap-2 pt-1">
                      <input
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Write a reply..."
                        className="flex-1 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs"
                      />
                      <button
                        onClick={() => submitReply(comment.id)}
                        className="px-3 py-1.5 rounded-lg ch-btn-primary text-xs font-semibold"
                      >
                        Send
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!post.comments_disabled && (
          <form onSubmit={submitComment} className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
            <input
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Add a comment..."
              className="flex-1 bg-transparent py-1.5 text-sm focus:outline-none text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500"
            />
            <button type="submit" className="p-2 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50">
              <Send className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </article>
  );
}
