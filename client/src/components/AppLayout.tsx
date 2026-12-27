import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Compass,
  Film,
  Home,
  LogOut,
  MessageCircle,
  Moon,
  PlusSquare,
  Settings,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ConnectHubLogo } from './ConnectHubLogo';

export function AppLayout({
  children,
  onOpenCreate,
  unreadNotifications: propUnread,
}: {
  children: React.ReactNode;
  onOpenCreate?: () => void;
  unreadNotifications?: number;
}) {
  const { profile, adminRole, unreadNotifications: ctxUnread, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const unreadCount = propUnread ?? ctxUnread;

  const navItems = [
    { to: '/feed', label: 'Home', icon: Home },
    { to: '/explore', label: 'Explore', icon: Compass },
    { to: '/reels', label: 'Reels', icon: Film },
    { to: '/messages', label: 'Messages', icon: MessageCircle },
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { to: '/activity', label: 'Activity', icon: Activity },
    { to: `/profile/${profile?.username || 'me'}`, label: 'Profile', icon: User },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 shrink-0 sticky top-0 h-screen p-4 border-r border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0E1016]">
        <Link to="/feed" className="mb-6 px-2 py-1">
          <ConnectHubLogo size="md" />
        </Link>

        <nav className="flex-1 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800/70'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5" />
                  <span>{item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="px-2 py-0.5 text-xs rounded-full bg-rose-600 text-white font-semibold">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </NavLink>
            );
          })}

          {adminRole && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-amber-600 text-white font-semibold'
                    : 'text-amber-600 dark:text-amber-400 hover:bg-amber-500/10'
                }`
              }
            >
              <ShieldCheck className="w-5 h-5" />
              <span>Admin Console</span>
            </NavLink>
          )}
        </nav>

        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
          {onOpenCreate && (
            <button
              onClick={onOpenCreate}
              className="w-full py-2.5 px-4 rounded-xl ch-btn-primary font-semibold text-sm flex items-center justify-center gap-2"
            >
              <PlusSquare className="w-4 h-4" />
              <span>Create Post / Reel</span>
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={toggleTheme}
              className="flex-1 py-2 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center justify-center gap-1.5 transition"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              onClick={async () => {
                await signOut();
                navigate('/');
              }}
              className="py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium flex items-center gap-1.5 transition"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-[#0E1016]/95 backdrop-blur-md border-b border-slate-200 dark:border-zinc-800">
        <Link to="/feed">
          <ConnectHubLogo size="sm" />
        </Link>
        <div className="flex items-center gap-2">
          {onOpenCreate && (
            <button
              onClick={onOpenCreate}
              className="p-2 rounded-lg bg-indigo-600 text-white"
              aria-label="Create"
            >
              <PlusSquare className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-slate-200 dark:border-zinc-800"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>
          <Link to="/notifications" className="relative p-2 rounded-lg border border-slate-200 dark:border-zinc-800">
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-[10px] text-white flex items-center justify-center font-bold">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 md:pb-8">{children}</main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around py-2 px-2 bg-white/95 dark:bg-[#0E1016]/95 backdrop-blur-md border-t border-slate-200 dark:border-zinc-800">
        {[
          { to: '/feed', icon: Home, label: 'Home' },
          { to: '/explore', icon: Compass, label: 'Explore' },
          { to: '/reels', icon: Film, label: 'Reels' },
          { to: '/messages', icon: MessageCircle, label: 'Chat' },
          { to: `/profile/${profile?.username || 'me'}`, icon: User, label: 'Profile' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium ${
                  isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-zinc-400'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
