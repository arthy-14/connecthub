import { useEffect, useState } from 'react';
import { Bell, Lock, Moon, Settings, Shield, Sun } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../lib/api';
import type { UserSettings } from '../types';

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [closeFriends, setCloseFriends] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const loadSettings = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ settings: UserSettings; blockedUsers: any[]; closeFriends: any[] }>('/api/settings');
      setSettings(res.settings);
      setBlockedUsers(res.blockedUsers || []);
      setCloseFriends(res.closeFriends || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const updateSetting = async (patch: Partial<UserSettings>) => {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSavedNotice('Settings saved');
      setTimeout(() => setSavedNotice(''), 1800);
    } catch (err: any) {
      setError(err.message || 'Failed to update settings');
    }
  };

  const unblock = async (id: string) => {
    try {
      await apiRequest(`/api/profiles/${id}/block`, { method: 'DELETE' });
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Failed to unblock user');
    }
  };

  const removeCloseFriend = async (id: string) => {
    try {
      await apiRequest(`/api/profiles/${id}/close-friend`, { method: 'DELETE' });
      await loadSettings();
    } catch (err: any) {
      setError(err.message || 'Failed to remove close friend');
    }
  };

  return (
    <AppLayout>
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Settings className="w-6 h-6 text-indigo-500" /> Account &amp; Privacy Settings
          </h1>
          {savedNotice && <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{savedNotice}</span>}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        {/* Appearance */}
        <section className="p-6 rounded-2xl ch-glass space-y-4">
          <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            {theme === 'dark' ? <Moon className="w-5 h-5 text-indigo-400" /> : <Sun className="w-5 h-5 text-amber-500" />}
            Theme Appearance
          </h2>
          <div className="flex gap-3">
            {(['dark', 'light'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => {
                  setTheme(mode);
                  updateSetting({ theme: mode });
                }}
                className={`px-5 py-2 rounded-xl text-sm font-semibold capitalize transition ${
                  theme === mode
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800'
                }`}
              >
                {mode} Mode
              </button>
            ))}
          </div>
        </section>

        {loading ? (
          <div className="h-48 rounded-2xl ch-glass animate-pulse" />
        ) : (
          <>
            {settings && (
              <section className="p-6 rounded-2xl ch-glass space-y-3">
                <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <Bell className="w-5 h-5 text-indigo-500" /> Notification Preferences
                </h2>
                {[
                  { key: 'notify_likes', label: 'Post & Reel Likes' },
                  { key: 'notify_comments', label: 'Comments & Replies' },
                  { key: 'notify_follows', label: 'New Followers & Requests' },
                  { key: 'notify_messages', label: 'Direct & Group Messages' },
                  { key: 'notify_story_reactions', label: 'Story Reactions' },
                  { key: 'notify_calls', label: 'Incoming Audio & Video Calls' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between py-2.5 border-b border-slate-200 dark:border-zinc-800 last:border-0 cursor-pointer"
                  >
                    <span className="text-sm text-slate-700 dark:text-zinc-300">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean((settings as any)[item.key])}
                      onChange={(e) => updateSetting({ [item.key]: e.target.checked } as any)}
                      className="w-4 h-4 accent-indigo-600"
                    />
                  </label>
                ))}
              </section>
            )}

            {settings && (
              <section className="p-6 rounded-2xl ch-glass space-y-4">
                <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <Lock className="w-5 h-5 text-indigo-500" /> Privacy &amp; Calling Permissions
                </h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase text-slate-500 dark:text-zinc-400">Allow Calls From</label>
                    <select
                      value={settings.allow_calls_from}
                      onChange={(e) => updateSetting({ allow_calls_from: e.target.value as any })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="everyone">Everyone</option>
                      <option value="followers">Followers Only</option>
                      <option value="nobody">Nobody</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase text-slate-500 dark:text-zinc-400">Allow Messages From</label>
                    <select
                      value={settings.allow_messages_from}
                      onChange={(e) => updateSetting({ allow_messages_from: e.target.value as any })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="everyone">Everyone</option>
                      <option value="followers">Followers Only</option>
                    </select>
                  </div>
                </div>
              </section>
            )}

            <section className="p-6 rounded-2xl ch-glass space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                <Shield className="w-5 h-5 text-emerald-500" /> Close Friends &amp; Blocked Accounts
              </h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase text-slate-500 dark:text-zinc-400">
                    Close Friends ({closeFriends.length})
                  </h3>
                  {closeFriends.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-zinc-400">None added yet.</p>
                  ) : (
                    closeFriends.map((cf) => (
                      <div
                        key={cf.friend_id}
                        className="flex items-center justify-between text-sm p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800"
                      >
                        <span>@{cf.friend?.username}</span>
                        <button onClick={() => removeCloseFriend(cf.friend_id)} className="text-xs text-rose-500">
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase text-slate-500 dark:text-zinc-400">
                    Blocked Users ({blockedUsers.length})
                  </h3>
                  {blockedUsers.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-zinc-400">No blocked users.</p>
                  ) : (
                    blockedUsers.map((b) => (
                      <div
                        key={b.blocked_id}
                        className="flex items-center justify-between text-sm p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800"
                      >
                        <span>@{b.blocked?.username}</span>
                        <button onClick={() => unblock(b.blocked_id)} className="text-xs text-emerald-500">
                          Unblock
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </AppLayout>
  );
}
