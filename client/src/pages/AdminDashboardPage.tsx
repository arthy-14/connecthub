import { useEffect, useState } from 'react';
import { CheckCircle, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { apiRequest } from '../lib/api';

export function AdminDashboardPage() {
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [content, setContent] = useState<{ posts: any[]; reels: any[] }>({ posts: [], reels: [] });
  const [tab, setTab] = useState<'users' | 'reports' | 'content'>('users');
  const [error, setError] = useState('');

  const loadAdminData = async () => {
    try {
      const [statsRes, usersRes, reportsRes, contentRes] = await Promise.all([
        apiRequest<{ stats: any }>('/api/admin/stats'),
        apiRequest<{ users: any[] }>('/api/admin/users'),
        apiRequest<{ reports: any[] }>('/api/admin/reports'),
        apiRequest<{ posts: any[]; reels: any[] }>('/api/admin/content'),
      ]);
      setStats(statsRes.stats);
      setUsers(usersRes.users || []);
      setReports(reportsRes.reports || []);
      setContent(contentRes);
    } catch (err: any) {
      setError(err.message || 'Admin access required');
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  const toggleSuspend = async (id: string, current: boolean) => {
    try {
      await apiRequest(`/api/admin/users/${id}/suspend`, {
        method: 'PATCH',
        body: JSON.stringify({ is_suspended: !current }),
      });
      await loadAdminData();
    } catch (err: any) {
      setError(err.message || 'Failed to update suspension status');
    }
  };

  const toggleVerify = async (id: string, current: boolean) => {
    try {
      await apiRequest(`/api/admin/users/${id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ is_verified: !current }),
      });
      await loadAdminData();
    } catch (err: any) {
      setError(err.message || 'Failed to update verification status');
    }
  };

  const resolveReport = async (id: string, status: 'resolved' | 'dismissed') => {
    try {
      await apiRequest(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAdminData();
    } catch (err: any) {
      setError(err.message || 'Failed to update report');
    }
  };

  const deletePost = async (id: string) => {
    try {
      await apiRequest(`/api/admin/posts/${id}`, { method: 'DELETE' });
      await loadAdminData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete post');
    }
  };

  const deleteReel = async (id: string) => {
    try {
      await apiRequest(`/api/admin/reels/${id}`, { method: 'DELETE' });
      await loadAdminData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete reel');
    }
  };

  return (
    <AppLayout>
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <ShieldCheck className="w-6 h-6 text-amber-500" /> Admin Console
          </h1>
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
            Authorized Personnel Only
          </span>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Users', value: stats.totalUsers },
              { label: 'Active (24h)', value: stats.activeUsers24h },
              { label: 'Total Posts', value: stats.totalPosts },
              { label: 'Total Reels', value: stats.totalReels },
              { label: 'Pending Reports', value: stats.pendingReports },
              { label: 'Total Calls', value: stats.totalCalls },
            ].map((s) => (
              <div key={s.label} className="p-4 rounded-2xl ch-glass">
                <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">{s.value}</div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">{s.label}</div>
              </div>
            ))}
          </div>
        )}

        <div className="inline-flex p-1 rounded-xl ch-glass">
          {(['users', 'reports', 'content'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold capitalize transition ${
                tab === t ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              {t === 'users' ? 'User Management' : t === 'reports' ? 'Moderation Reports' : 'Content Moderation'}
            </button>
          ))}
        </div>

        {tab === 'users' && (
          <div className="rounded-2xl ch-glass p-5 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 dark:text-zinc-400 border-b border-slate-200 dark:border-zinc-800">
                <tr>
                  <th className="py-3">Username</th>
                  <th>Status</th>
                  <th>Verified</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 font-semibold">@{u.username}</td>
                    <td>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          u.is_suspended
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        }`}
                      >
                        {u.is_suspended ? 'Suspended' : 'Active'}
                      </span>
                    </td>
                    <td>{u.is_verified ? '✓ Verified' : 'Standard'}</td>
                    <td className="text-right space-x-2">
                      <button
                        onClick={() => toggleVerify(u.id, u.is_verified)}
                        className="px-3 py-1 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> {u.is_verified ? 'Unverify' : 'Verify'}
                      </button>
                      <button
                        onClick={() => toggleSuspend(u.id, u.is_suspended)}
                        className="px-3 py-1 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <UserX className="w-3.5 h-3.5" /> {u.is_suspended ? 'Unsuspend' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'reports' && (
          <div className="space-y-3">
            {reports.length === 0 ? (
              <div className="p-8 rounded-2xl ch-glass text-center text-sm text-slate-500 dark:text-zinc-400">
                No reports found.
              </div>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-4 rounded-2xl ch-glass flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-500" />
                      <span>
                        {r.target_type.toUpperCase()} • {r.reason}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800">{r.status}</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                      Reported by @{r.reporter?.username} • Target ID: {r.target_id}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => resolveReport(r.id, 'resolved')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <CheckCircle className="w-3.5 h-3.5" /> Resolve
                    </button>
                    <button
                      onClick={() => resolveReport(r.id, 'dismissed')}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs font-semibold"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'content' && (
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl ch-glass space-y-3">
              <h3 className="font-bold text-sm">Recent Posts ({content.posts.length})</h3>
              {content.posts.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold">@{p.author?.username}: </span>
                    <span className="truncate">{p.caption || 'Media post'}</span>
                  </div>
                  <button onClick={() => deletePost(p.id)} className="text-rose-500 shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="p-5 rounded-2xl ch-glass space-y-3">
              <h3 className="font-bold text-sm">Recent Reels ({content.reels.length})</h3>
              {content.reels.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold">@{r.author?.username}: </span>
                    <span className="truncate">{r.caption || 'Video reel'}</span>
                  </div>
                  <button onClick={() => deleteReel(r.id)} className="text-rose-500 shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
