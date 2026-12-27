import React, { useState } from 'react';
import { Film, Image, Loader2, MapPin, Sparkles, Upload, X } from 'lucide-react';
import { apiRequest, uploadMedia } from '../lib/api';

type CreateTab = 'post' | 'story' | 'reel';

export function CreateMediaModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [tab, setTab] = useState<CreateTab>('post');
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [audioTitle, setAudioTitle] = useState('Original Audio');
  const [closeFriendsOnly, setCloseFriendsOnly] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (tab === 'post') {
      setFiles(selected.slice(0, 10));
    } else {
      setFiles(selected.slice(0, 1));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    if (files.length === 0) {
      setError('Please select at least one media file.');
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'post') {
        const uploadedItems = await Promise.all(
          files.map(async (file) => {
            const res = await uploadMedia('posts', file);
            return {
              url: res.url,
              type: file.type.startsWith('video/') ? ('video' as const) : ('image' as const),
            };
          })
        );
        await apiRequest('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            caption,
            location,
            media_urls: uploadedItems,
          }),
        });
      } else if (tab === 'story') {
        const file = files[0];
        const res = await uploadMedia('stories', file);
        await apiRequest('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            media_url: res.url,
            media_type: file.type.startsWith('video/') ? 'video' : 'image',
            caption,
            close_friends_only: closeFriendsOnly,
          }),
        });
      } else {
        const file = files[0];
        const res = await uploadMedia('reels', file);
        await apiRequest('/api/reels', {
          method: 'POST',
          body: JSON.stringify({
            video_url: res.url,
            caption,
            audio_title: audioTitle || 'Original Audio',
          }),
        });
      }

      setFiles([]);
      setCaption('');
      setLocation('');
      onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to publish content');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:border-indigo-500 focus:outline-none text-sm';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl ch-glass p-6 space-y-5 relative shadow-2xl">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Create New Content</h2>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          {[
            { id: 'post' as const, label: 'Post', icon: Image },
            { id: 'story' as const, label: 'Story (24h)', icon: Sparkles },
            { id: 'reel' as const, label: 'Reel', icon: Film },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setFiles([]);
                }}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  tab === item.id ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block border-2 border-dashed border-slate-300 dark:border-zinc-700 hover:border-indigo-500 rounded-xl p-6 text-center cursor-pointer transition bg-slate-50 dark:bg-zinc-900/50">
            <Upload className="w-7 h-7 mx-auto text-indigo-500 mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
              {files.length > 0
                ? `${files.length} file${files.length > 1 ? 's' : ''} selected (${files.map((f) => f.name).join(', ')})`
                : tab === 'post'
                ? 'Select up to 10 photos or videos (max 50MB)'
                : tab === 'reel'
                ? 'Select a short video (MP4/WebM, max 50MB)'
                : 'Select a photo or video for your 24h story'}
            </p>
            <input
              type="file"
              multiple={tab === 'post'}
              accept={tab === 'reel' ? 'video/*' : 'image/*,video/*'}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <textarea
            rows={3}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write a caption... Use #hashtags for discovery"
            className={inputCls}
          />

          {tab === 'post' && (
            <div className="relative">
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Add location (optional)"
                className={`${inputCls} pl-10`}
              />
            </div>
          )}

          {tab === 'reel' && (
            <input
              type="text"
              value={audioTitle}
              onChange={(e) => setAudioTitle(e.target.value)}
              placeholder="Audio track title"
              className={inputCls}
            />
          )}

          {tab === 'story' && (
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 cursor-pointer">
              <span className="text-sm font-medium text-slate-700 dark:text-zinc-200">Share with Close Friends only</span>
              <input
                type="checkbox"
                checked={closeFriendsOnly}
                onChange={(e) => setCloseFriendsOnly(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-xl ch-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{submitting ? 'Uploading & Publishing...' : `Publish ${tab.charAt(0).toUpperCase() + tab.slice(1)}`}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
