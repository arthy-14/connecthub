import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  Film,
  Heart,
  MessageCircle,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Video,
} from 'lucide-react';
import { ConnectHubLogo } from '../components/ConnectHubLogo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Feed & 24-Hour Stories',
    desc: 'Share multi-photo or video posts, tag topics with hashtags, and post 24-hour Stories with Close Friends privacy.',
  },
  {
    icon: Film,
    title: 'Vertical Reels',
    desc: 'Watch and publish short vertical videos with smooth autoplay, likes, comments, views tracking, and bookmarks.',
  },
  {
    icon: MessageCircle,
    title: 'Real-Time Messaging',
    desc: 'One-to-one and group chats powered by Supabase Realtime with typing indicators, read receipts, reactions, and voice notes.',
  },
  {
    icon: Video,
    title: 'WebRTC Audio & Video Calls',
    desc: 'Peer-to-peer audio, video, and group video calling with real signaling, STUN/TURN support, and persistent call logs.',
  },
  {
    icon: Compass,
    title: 'Explore & Analytics',
    desc: 'Search creators, posts, and hashtags, organize saved collections, and review engagement metrics on your activity dashboard.',
  },
  {
    icon: ShieldCheck,
    title: 'Row Level Security & Moderation',
    desc: 'PostgreSQL RLS policies, private account follow approvals, blocking, reporting, and role-gated moderation tools.',
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="max-w-6xl mx-auto px-4 sm:px-5 py-4 sm:py-5 flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-zinc-800/80">
        <ConnectHubLogo size="sm" />
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={toggleTheme}
            className="p-2 rounded-xl border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>
          {user ? (
            <Link to="/feed" className="px-4 py-2 rounded-xl ch-btn-primary font-semibold text-sm">
              Open App
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 transition whitespace-nowrap"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="px-4 py-2 rounded-xl ch-btn-primary font-semibold text-xs sm:text-sm whitespace-nowrap"
              >
                Join Free
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-6xl mx-auto px-5 py-14 sm:py-20 grid lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <span>Social Feed • Reels • Live Chat • WebRTC Calling</span>
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.12] text-slate-900 dark:text-white">
            Connect with people, share stories, and{' '}
            <span className="text-indigo-600 dark:text-indigo-400">talk in real time.</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 dark:text-zinc-400 max-w-xl leading-relaxed">
            ConnectHub brings together photo &amp; video posts, 24-hour Stories, vertical Reels, instant messaging,
            and peer-to-peer WebRTC audio &amp; video calls backed by Supabase.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              to={user ? '/feed' : '/signup'}
              className="px-6 py-3 rounded-xl ch-btn-primary font-semibold text-sm sm:text-base inline-flex items-center gap-2"
            >
              <span>{user ? 'Open Home Feed' : 'Create Account'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/login"
              className="px-6 py-3 rounded-xl ch-glass font-semibold text-sm sm:text-base hover:bg-slate-50 dark:hover:bg-zinc-800/70 transition"
            >
              Sign In
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-3 max-w-md">
            {[
              { label: 'Messaging', value: 'Realtime' },
              { label: 'Calls', value: 'WebRTC' },
              { label: 'Database', value: 'Postgres RLS' },
            ].map((stat) => (
              <div key={stat.label} className="p-2.5 sm:p-3 rounded-xl ch-glass">
                <div className="text-[11px] sm:text-base font-bold text-slate-900 dark:text-white leading-tight">{stat.value}</div>
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400 mt-0.5">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Clean Authentic Social Card Mockup */}
        <div className="lg:col-span-5">
          <div className="p-4 rounded-2xl ch-glass space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full p-0.5 ch-story-ring">
                  <div className="w-full h-full rounded-full bg-slate-900 flex items-center justify-center font-bold text-xs text-white">
                    NS
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-sm flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <span>@nova_studio</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-sky-500 text-[10px] text-white font-bold">✓</span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">San Francisco • 12m ago</div>
                </div>
              </div>
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">● Online</span>
            </div>

            <div className="h-56 rounded-xl bg-slate-900 border border-zinc-800 relative overflow-hidden flex items-end p-5">
              <div className="absolute inset-0 bg-gradient-to-tr from-slate-950 via-slate-900/90 to-indigo-950/80" />
              <div className="relative z-10 text-white space-y-1">
                <span className="text-xs font-semibold text-indigo-300">#photography #community</span>
                <p className="font-semibold text-base leading-snug">
                  Golden hour walk through the city — drop your weekend shots below.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 text-xs font-semibold text-slate-600 dark:text-zinc-400">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                  <Heart className="w-4 h-4 fill-current" /> 1,284
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4" /> 94
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Group Call Ready
                </span>
              </div>
              <span>Saved</span>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section className="max-w-6xl mx-auto px-5 pb-20">
        <div className="max-w-xl mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Everything built for real social interaction
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 mt-2">
            Full-stack persistence, media storage, real-time messaging, and peer-to-peer calling in one unified app.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="p-5 rounded-2xl ch-glass space-y-3 hover:border-indigo-500/40 transition-colors">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{f.title}</h3>
                <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
