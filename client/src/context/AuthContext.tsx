import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { apiRequest, getValidAccessToken } from '../lib/api';
import { isSupabaseReady, supabase } from '../lib/supabase';
import type { Profile } from '../types';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  adminRole: string | null;
  unreadNotifications: number;
  loading: boolean;
  supabaseConfigured: boolean;
  refreshProfile: (accessToken?: string) => Promise<Profile | null>;
  refreshUnreadCount: () => Promise<void>;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  profile: null,
  adminRole: null,
  unreadNotifications: 0,
  loading: true,
  supabaseConfigured: false,
  refreshProfile: async () => null,
  refreshUnreadCount: async () => {},
  setUnreadNotifications: () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [adminRole, setAdminRole] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);

  const refreshUnreadCount = useCallback(async () => {
    if (!supabase) return;
    try {
      const res = await apiRequest<{ notifications: Array<{ is_read: boolean }> }>('/api/notifications');
      setUnreadNotifications((res.notifications || []).filter((n) => !n.is_read).length);
    } catch {
      // ignore if notifications table does not exist yet
    }
  }, []);

  const fetchMe = useCallback(
    async (accessToken?: string): Promise<Profile | null> => {
      if (!supabase) {
        setProfile(null);
        setAdminRole(null);
        return null;
      }
      try {
        const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
        const me = await apiRequest<{ profile: Profile; adminRole: string | null }>('/api/auth/me', {
          headers,
        });
        setProfile(me.profile);
        setAdminRole(me.adminRole);
        apiRequest('/api/profiles/me', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ is_online: true }),
        }).catch(() => {});
        refreshUnreadCount();
        return me.profile;
      } catch {
        setProfile(null);
        setAdminRole(null);
        return null;
      }
    },
    [refreshUnreadCount]
  );

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        fetchMe(data.session.access_token).finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
        fetchMe(nextSession.access_token);
      } else if (!nextSession) {
        setProfile(null);
        setAdminRole(null);
        setUnreadNotifications(0);
      }
    });

    const refreshOnFocus = () => {
      if (document.visibilityState !== 'visible') return;
      getValidAccessToken().then((token) => {
        if (!token) return;
        supabase?.auth.getSession().then(({ data }) => {
          if (data.session) {
            setSession(data.session);
            setUser(data.session.user);
          }
        });
      });
    };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);

    return () => {
      sub.subscription.unsubscribe();
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [fetchMe]);

  useEffect(() => {
    const onWsEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.type === 'notification-event' || detail?.type === 'chat-event') {
        refreshUnreadCount();
      }
    };
    window.addEventListener('connecthub:ws-event', onWsEvent);

    if (!supabase || !user) {
      return () => {
        window.removeEventListener('connecthub:ws-event', onWsEvent);
      };
    }
    const ch = supabase
      .channel(`global-notifs-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` },
        () => {
          refreshUnreadCount();
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('connecthub:ws-event', onWsEvent);
      supabase?.removeChannel(ch);
    };
  }, [user, refreshUnreadCount]);

  const signOut = async () => {
    if (supabase) {
      await apiRequest('/api/profiles/me', {
        method: 'PATCH',
        body: JSON.stringify({ is_online: false }),
      }).catch(() => {});
      await supabase.auth.signOut();
    }
    setSession(null);
    setUser(null);
    setProfile(null);
    setAdminRole(null);
    setUnreadNotifications(0);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        adminRole,
        unreadNotifications,
        loading,
        supabaseConfigured: isSupabaseReady,
        refreshProfile: fetchMe,
        refreshUnreadCount,
        setUnreadNotifications,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
