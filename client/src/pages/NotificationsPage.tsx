import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Heart, MessageCircle, Phone, PhoneOff, Sparkles, UserPlus } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { SafeAvatar } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { apiRequest } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { CallRecord, NotificationItem } from '../types';

export function NotificationsPage() {
  const { user, setUnreadNotifications } = useAuth();
  const { startCall } = useCall();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [followRequests, setFollowRequests] = useState<any[]>([]);
  const [ringingCalls, setRingingCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [callNotice, setCallNotice] = useState('');

  const loadNotifications = async () => {
    setLoading(true);
    setError('');
    try {
      const [notifRes, reqRes, callsRes] = await Promise.all([
        apiRequest<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiRequest<{ requests: any[] }>('/api/profiles/me/follow-requests').catch(() => ({ requests: [] })),
        apiRequest<{ calls: CallRecord[] }>('/api/calls/history').catch(() => ({ calls: [] })),
      ]);
      const items = notifRes.notifications || [];
      setNotifications(items);
      setUnreadNotifications(items.filter((n) => !n.is_read).length);
      setFollowRequests(reqRes.requests || []);
      setRingingCalls((callsRes.calls || []).filter((c) => c.status === 'ringing' && c.caller_id !== user?.id));
    } catch (err: any) {
      setError(err.message || 'Unable to load notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
    const onWsEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.type === 'notification-event' || detail?.type === 'chat-event') {
        loadNotifications();
      }
    };
    window.addEventListener('connecthub:ws-event', onWsEvent);
    if (!supabase || !user) {
      return () => {
        window.removeEventListener('connecthub:ws-event', onWsEvent);
      };
    }
    const ch = supabase
      .channel(`notifs-page-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` },
        () => loadNotifications()
      )
      .subscribe();
    return () => {
      window.removeEventListener('connecthub:ws-event', onWsEvent);
      supabase?.removeChannel(ch);
    };
  }, [user]);

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadNotifications(0);
    } catch (err: any) {
      setError(err.message || 'Failed to mark notifications read');
    }
  };

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {});
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, is_read: true } : n));
      setUnreadNotifications(next.filter((n) => !n.is_read).length);
      return next;
    });
  };

  const handleFollowRespond = async (requestId: string, action: 'accept' | 'reject') => {
    try {
      await apiRequest(`/api/profiles/follow-requests/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      await loadNotifications();
    } catch (err: any) {
      setError(err.message || 'Failed to respond to follow request');
    }
  };

  const handleCallRespond = async (call: CallRecord, action: 'accept' | 'decline') => {
    setCallNotice('');
    if (action === 'decline') {
      await apiRequest(`/api/calls/${call.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected' }),
      }).catch(() => {});
      await loadNotifications();
      return;
    }
    // Attempt genuine WebRTC call initiation to caller; never fakes a connected stream if caller is offline
    await apiRequest(`/api/calls/${call.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'missed' }),
    }).catch(() => {});
    await startCall({
      calleeIds: [call.caller_id],
      callType: call.call_type,
      conversationId: call.conversation_id || null,
      calleeNames: { [call.caller_id]: call.caller?.username || 'Caller' },
    });
    setCallNotice(`Attempting live WebRTC connection with @${call.caller?.username || 'caller'}...`);
    await loadNotifications();
  };

  const handleNotificationClick = async (n: NotificationItem) => {
    if (!n.is_read) await markRead(n.id);
    if (n.type.includes('follow') && n.actor?.username) {
      navigate(`/profile/${n.actor.username}`);
    } else if (n.type === 'message' && n.entity_id) {
      navigate(`/messages?c=${n.entity_id}`);
    } else if (n.type.startsWith('reel_')) {
      navigate('/reels');
    } else if (n.type === 'call') {
      navigate('/messages');
    } else {
      navigate('/feed');
    }
  };

  const getIcon = (type: string) => {
    if (type.includes('like')) return <Heart className="w-4 h-4 text-rose-500" />;
    if (type.includes('comment') || type.includes('reply') || type === 'message')
      return <MessageCircle className="w-4 h-4 text-sky-500" />;
    if (type.includes('follow')) return <UserPlus className="w-4 h-4 text-indigo-500" />;
    if (type === 'call') return <Phone className="w-4 h-4 text-emerald-500" />;
    return <Sparkles className="w-4 h-4 text-amber-500" />;
  };

  return (
    <AppLayout unreadNotifications={notifications.filter((n) => !n.is_read).length}>
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Bell className="w-6 h-6 text-indigo-500" /> Notifications
          </h1>
          <button
            onClick={markAllRead}
            className="px-4 py-2 rounded-xl ch-glass text-xs font-semibold flex items-center gap-1.5 hover:border-indigo-500"
          >
            <CheckCheck className="w-4 h-4 text-emerald-500" /> Mark All Read
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}
        {callNotice && (
          <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-sm">
            {callNotice}
          </div>
        )}

        {/* Incoming Ringing Calls */}
        {ringingCalls.length > 0 && (
          <section className="space-y-2.5">
            {ringingCalls.map((call) => (
              <div
                key={call.id}
                className="p-4 rounded-2xl ch-glass border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-slate-800 text-white overflow-hidden flex items-center justify-center font-bold text-xs">
                    <SafeAvatar src={call.caller?.avatar_url} username={call.caller?.username} />
                  </div>
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-white">
                      Incoming {call.call_type.replace('_', ' ')} call from @{call.caller?.username}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {call.caller?.full_name || 'ConnectHub Caller'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCallRespond(call, 'accept')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Phone className="w-3.5 h-3.5" /> Accept
                  </button>
                  <button
                    onClick={() => handleCallRespond(call, 'decline')}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <PhoneOff className="w-3.5 h-3.5" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Pending Follow Requests */}
        {followRequests.length > 0 && (
          <section className="p-4 rounded-2xl ch-glass space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Follow Requests ({followRequests.length})
            </h2>
            {followRequests.map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-3">
                <button
                  onClick={() => navigate(`/profile/${req.requester?.username || ''}`)}
                  className="flex items-center gap-2.5 text-left"
                >
                  <div className="w-9 h-9 rounded-full bg-slate-800 text-white overflow-hidden flex items-center justify-center text-xs font-bold">
                    <SafeAvatar src={req.requester?.avatar_url} username={req.requester?.username} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">@{req.requester?.username}</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">{req.requester?.full_name}</div>
                  </div>
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleFollowRespond(req.id, 'accept')}
                    className="px-3 py-1.5 rounded-lg ch-btn-primary text-xs font-semibold"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => handleFollowRespond(req.id, 'reject')}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs font-semibold"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-2xl ch-glass animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="p-10 rounded-2xl ch-glass text-center text-sm text-slate-500 dark:text-zinc-400">
            You&apos;re all caught up! Real-time activity alerts will appear here.
          </div>
        ) : (
          <div className="space-y-2.5">
            {notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => handleNotificationClick(n)}
                className={`p-4 rounded-2xl ch-glass flex items-center justify-between gap-4 cursor-pointer transition hover:border-indigo-500/40 ${
                  !n.is_read ? 'border-indigo-500/40 bg-indigo-50/60 dark:bg-indigo-950/20' : 'opacity-85'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                    {n.actor ? (
                      <SafeAvatar
                        src={n.actor.avatar_url}
                        username={n.actor.username}
                        fallbackClassName="text-xs font-bold text-slate-700 dark:text-zinc-200"
                      />
                    ) : (
                      getIcon(n.type)
                    )}
                  </div>
                  <div>
                    <p className="text-sm text-slate-800 dark:text-zinc-200">
                      {n.actor?.username && <span className="font-semibold mr-1.5">@{n.actor.username}</span>}
                      <span>{n.message}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">{new Date(n.created_at).toLocaleString()}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {getIcon(n.type)}
                  {!n.is_read && <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
