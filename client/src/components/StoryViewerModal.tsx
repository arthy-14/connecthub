import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { StoryGroup } from '../types';
import { SafeAvatar, SafeMediaImage } from './SafeImage';

const STORY_REACTIONS = ['❤️', '🔥', '😍', '😂', '👏'];

export function StoryViewerModal({
  groups,
  initialGroupIndex,
  onClose,
  onRefresh,
}: {
  groups: StoryGroup[];
  initialGroupIndex: number;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const { user } = useAuth();
  const [groupIdx, setGroupIdx] = useState(initialGroupIndex);
  const [storyIdx, setStoryIdx] = useState(0);
  const [viewers, setViewers] = useState<Array<{ viewed_at: string; reaction?: string; viewer: any }>>([]);
  const [showViewers, setShowViewers] = useState(false);
  const [reactionSent, setReactionSent] = useState('');

  const currentGroup = groups[groupIdx];
  const currentStory = currentGroup?.stories[storyIdx];
  const isOwner = currentStory?.user_id === user?.id;

  useEffect(() => {
    if (!currentStory) return;
    setReactionSent('');
    apiRequest(`/api/stories/${currentStory.id}/view`, {
      method: 'POST',
      body: JSON.stringify({}),
    }).catch(() => {});

    if (isOwner) {
      apiRequest<{ viewers: any[] }>(`/api/stories/${currentStory.id}/viewers`)
        .then((res) => setViewers(res.viewers))
        .catch(() => {});
    }
  }, [currentStory?.id, isOwner]);

  const goNext = useCallback(() => {
    if (!currentGroup) return;
    if (storyIdx + 1 < currentGroup.stories.length) {
      setStoryIdx(storyIdx + 1);
    } else if (groupIdx + 1 < groups.length) {
      setGroupIdx(groupIdx + 1);
      setStoryIdx(0);
    } else {
      onClose();
    }
  }, [currentGroup, storyIdx, groupIdx, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (storyIdx > 0) {
      setStoryIdx(storyIdx - 1);
    } else if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx(groupIdx - 1);
      setStoryIdx(Math.max(0, prevGroup.stories.length - 1));
    }
  }, [storyIdx, groupIdx, groups]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goNext, goPrev]);

  if (!currentGroup || !currentStory) return null;

  const sendReaction = async (emoji: string) => {
    await apiRequest(`/api/stories/${currentStory.id}/view`, {
      method: 'POST',
      body: JSON.stringify({ reaction: emoji }),
    });
    setReactionSent(emoji);
  };

  const deleteStory = async () => {
    await apiRequest(`/api/stories/${currentStory.id}`, { method: 'DELETE' });
    onRefresh();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
      <button onClick={goPrev} className="hidden sm:flex p-3 rounded-full bg-white/10 text-white hover:bg-white/20 mr-4">
        <ChevronLeft className="w-6 h-6" />
      </button>

      <div className="relative w-full max-w-md h-[82vh] rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 flex flex-col">
        {/* Progress Bars */}
        <div className="absolute top-3 inset-x-3 z-20 flex gap-1.5">
          {currentGroup.stories.map((s, idx) => (
            <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
              <div className={`h-full ${idx <= storyIdx ? 'bg-white w-full' : 'w-0'}`} />
            </div>
          ))}
        </div>

        {/* Header */}
        <div className="absolute top-6 inset-x-4 z-20 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-white font-bold text-xs">
              <SafeAvatar src={currentGroup.user.avatar_url} username={currentGroup.user.username} />
            </div>
            <div className="text-white">
              <div className="text-sm font-semibold flex items-center gap-1.5">
                <span>@{currentGroup.user.username}</span>
                {currentStory.close_friends_only && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-600 text-white font-semibold">
                    Close Friends
                  </span>
                )}
              </div>
              <div className="text-[11px] text-white/70">{new Date(currentStory.created_at).toLocaleTimeString()}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isOwner && (
              <button onClick={deleteStory} className="p-2 rounded-full bg-black/50 text-rose-400 hover:bg-rose-500/20">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button onClick={onClose} className="p-2 rounded-full bg-black/50 text-white hover:bg-white/20">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Media */}
        <div className="flex-1 relative flex items-center justify-center bg-black" onClick={goNext}>
          {currentStory.media_type === 'video' ? (
            <video src={currentStory.media_url} autoPlay playsInline controls className="w-full h-full object-contain" />
          ) : (
            <SafeMediaImage src={currentStory.media_url} alt={currentStory.caption} className="w-full h-full object-contain" />
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className="sm:hidden absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/55 text-white hover:bg-black/80 z-20"
            aria-label="Previous story"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className="sm:hidden absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/55 text-white hover:bg-black/80 z-20"
            aria-label="Next story"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          {currentStory.caption && (
            <div className="absolute bottom-16 inset-x-4 p-3 rounded-xl bg-black/70 text-white text-sm text-center">
              {currentStory.caption}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between gap-3">
          {isOwner ? (
            <button onClick={() => setShowViewers((v) => !v)} className="flex items-center gap-2 text-sm font-semibold text-white">
              <Eye className="w-4 h-4 text-indigo-400" />
              <span>{currentStory.views_count} viewers</span>
            </button>
          ) : (
            <div className="flex items-center justify-around w-full">
              {STORY_REACTIONS.map((emoji) => (
                <button key={emoji} onClick={() => sendReaction(emoji)} className="text-2xl hover:scale-125 transition">
                  {emoji}
                </button>
              ))}
              {reactionSent && <span className="text-xs text-emerald-400 font-semibold">Sent {reactionSent}</span>}
            </div>
          )}
        </div>

        {showViewers && isOwner && (
          <div className="absolute inset-x-0 bottom-14 max-h-60 overflow-y-auto bg-zinc-900 border-t border-zinc-800 p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase text-zinc-400">Story Viewers</h4>
            {viewers.length === 0 ? (
              <p className="text-xs text-zinc-500">No views yet.</p>
            ) : (
              viewers.map((v, i) => (
                <div key={i} className="flex items-center justify-between text-sm text-white">
                  <span>@{v.viewer?.username}</span>
                  <span>{v.reaction || ''}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <button onClick={goNext} className="hidden sm:flex p-3 rounded-full bg-white/10 text-white hover:bg-white/20 ml-4">
        <ChevronRight className="w-6 h-6" />
      </button>
    </div>
  );
}
