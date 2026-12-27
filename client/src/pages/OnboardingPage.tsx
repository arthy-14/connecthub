import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Check } from 'lucide-react';
import { ConnectHubLogo } from '../components/ConnectHubLogo';
import { useAuth } from '../context/AuthContext';
import { apiRequest, uploadMedia } from '../lib/api';

const INTEREST_OPTIONS = [
  'Photography',
  'Music',
  'Tech',
  'Design',
  'Travel',
  'Fitness',
  'Gaming',
  'Food',
  'Fashion',
  'Cinema',
  'Art',
  'Startups',
];

export function OnboardingPage() {
  const { profile, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState(profile?.username || '');
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url || '');
  const [interests, setInterests] = useState<string[]>(profile?.interests || []);
  const [isPrivate, setIsPrivate] = useState(profile?.is_private || false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!profile) return;
    setUsername((prev) => prev || profile.username || '');
    setFullName((prev) => prev || profile.full_name || '');
    setBio((prev) => prev || profile.bio || '');
    setAvatarUrl((prev) => prev || profile.avatar_url || '');
  }, [profile]);

  const toggleInterest = (tag: string) => {
    setInterests((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const uploaded = await uploadMedia('avatars', file);
      setAvatarUrl(uploaded.url);
    } catch (err: any) {
      setError(err.message || 'Avatar upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await apiRequest('/api/auth/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          full_name: fullName.trim(),
          bio: bio.trim(),
          interests,
          is_private: isPrivate,
          avatar_url: avatarUrl,
        }),
      });
      await refreshProfile();
      navigate('/feed');
    } catch (err: any) {
      setError(err.message || 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:border-indigo-500 focus:outline-none text-sm';

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl ch-glass p-7 sm:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <ConnectHubLogo size="sm" />
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300">
            Profile Setup
          </span>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Complete your profile</h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
            Add your photo, bio, and interests to personalize your feed.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleComplete} className="space-y-5">
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-full border-2 border-indigo-500/40 bg-slate-100 dark:bg-zinc-900 overflow-hidden flex items-center justify-center shrink-0">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
              ) : (
                <Camera className="w-7 h-7 text-slate-400" />
              )}
            </div>
            <label className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800 text-sm font-semibold cursor-pointer transition">
              {uploading ? 'Uploading...' : 'Upload Profile Photo'}
              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Username</label>
              <input required value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Full Name</label>
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Bio</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell people a bit about yourself..."
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Interests</label>
            <div className="flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((tag) => {
                const selected = interests.includes(tag);
                return (
                  <button
                    type="button"
                    key={tag}
                    onClick={() => toggleInterest(tag)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1 transition ${
                      selected
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    <span>{tag}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 cursor-pointer">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">Private Account</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Only approved followers can see your posts and stories
              </div>
            </div>
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="w-4 h-4 accent-indigo-600"
            />
          </label>

          <button
            type="submit"
            disabled={saving || uploading}
            className="w-full py-3 rounded-xl ch-btn-primary font-semibold text-sm disabled:opacity-60"
          >
            {saving ? 'Saving Profile...' : 'Continue to ConnectHub'}
          </button>
        </form>
      </div>
    </div>
  );
}
