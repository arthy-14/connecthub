import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import { ConnectHubLogo } from '../components/ConnectHubLogo';
import { SafeAvatar } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { supabase } from '../lib/supabase';

function SupabaseNotice() {
  const { supabaseConfigured } = useAuth();
  if (supabaseConfigured) return null;
  return (
    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs space-y-1">
      <div className="font-semibold flex items-center gap-1.5">
        <AlertTriangle className="w-4 h-4" />
        <span>Supabase Configuration Required</span>
      </div>
      <p>
        Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>connecthub/.env</code> to
        enable registration and sign-in.
      </p>
    </div>
  );
}

const inputCls =
  'w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none text-sm';

export function LoginPage() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [demoAccounts, setDemoAccounts] = useState<Array<{ username: string; full_name: string; email: string; avatar_url?: string }>>([]);
  const [demoPass, setDemoPass] = useState('');

  useEffect(() => {
    apiRequest<{ demoPassword: string; accounts: any[] }>('/api/demo/accounts', { skipAuth: true })
      .then((res) => {
        setDemoAccounts(res.accounts || []);
        setDemoPass(res.demoPassword || '');
      })
      .catch(() => {});
  }, []);

  const signInWithCreds = async (targetEmail: string, targetPass: string) => {
    setError('');
    if (!supabase) {
      setError('Supabase is not configured on the frontend.');
      return;
    }
    setLoading(true);
    const cleanEmail = targetEmail.trim().toLowerCase();
    try {
      const loginRes = await apiRequest<{ session: { access_token: string; refresh_token: string } }>('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email: cleanEmail, password: targetPass }),
      });
      if (loginRes.session?.access_token && loginRes.session?.refresh_token) {
        await supabase.auth.setSession({
          access_token: loginRes.session.access_token,
          refresh_token: loginRes.session.refresh_token,
        });
        await refreshProfile(loginRes.session.access_token);
        setLoading(false);
        navigate('/feed');
        return;
      }
    } catch (serverErr: any) {
      if (serverErr?.status === 401) {
        setLoading(false);
        setError(serverErr.message || 'Invalid email or password.');
        return;
      }
    }

    try {
      const { data, error: authErr } = await supabase.auth.signInWithPassword({ email: cleanEmail, password: targetPass });
      if (authErr) {
        setLoading(false);
        setError(
          authErr.message.includes('Invalid login credentials')
            ? 'Invalid email or password. Please check your details, reset your password, or create a new account.'
            : authErr.message
        );
        return;
      }
      if (data.session?.access_token) {
        await refreshProfile(data.session.access_token);
      }
      setLoading(false);
      navigate('/feed');
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || 'Unable to sign in right now. Please try again.');
    }
  };

  const handleQuickSignIn = async (acc: { username: string; email: string }) => {
    setError('');
    if (!supabase) {
      setError('Supabase is not configured on the frontend.');
      return;
    }
    setLoading(true);
    try {
      const direct = demoPass
        ? await supabase.auth.signInWithPassword({ email: acc.email, password: demoPass })
        : { data: { session: null }, error: { message: 'needs_sync' } };

      if (!direct.error && direct.data?.session?.access_token) {
        await refreshProfile(direct.data.session.access_token);
        setLoading(false);
        navigate('/feed');
        return;
      }

      const res = await apiRequest<{ session: { access_token: string; refresh_token: string } }>('/api/auth/demo-login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ username: acc.username, email: acc.email }),
      });

      if (res.session?.access_token && res.session?.refresh_token) {
        await supabase.auth.setSession({
          access_token: res.session.access_token,
          refresh_token: res.session.refresh_token,
        });
        await refreshProfile(res.session.access_token);
        setLoading(false);
        navigate('/feed');
        return;
      }
      setLoading(false);
      setError('Unable to complete Quick Sign In.');
    } catch (err: any) {
      setLoading(false);
      setError(err.message || 'Unable to complete Quick Sign In.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await signInWithCreds(email, password);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl ch-glass p-7 sm:p-8 space-y-5">
        <div className="text-center space-y-1.5">
          <Link to="/" className="inline-block">
            <ConnectHubLogo size="md" />
          </Link>
          <h1 className="text-2xl font-bold pt-2 text-slate-900 dark:text-white">Welcome back</h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400">Sign in to your ConnectHub account</p>
        </div>

        <SupabaseNotice />

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={`${inputCls} pl-10`}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Password</label>
              <Link to="/forgot-password" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type={showPass ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className={`${inputCls} pl-10 pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                aria-label="Toggle password visibility"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl ch-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{loading ? 'Signing in...' : 'Sign In'}</span>
          </button>
        </form>

        <p className="text-center text-sm text-slate-500 dark:text-zinc-400">
          Don&apos;t have an account?{' '}
          <Link to="/signup" className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
            Create one
          </Link>
        </p>

        {demoAccounts.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Quick Sign In
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/30">
                Demo Mode • Sample Accounts
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {demoAccounts.slice(0, 5).map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickSignIn(acc)}
                  className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-indigo-500 text-left text-xs transition flex items-center gap-2.5"
                >
                  <div className="w-8 h-8 rounded-full bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                    <SafeAvatar src={acc.avatar_url} username={acc.username} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold truncate text-slate-900 dark:text-white">{acc.full_name}</div>
                    <div className="text-[10px] text-slate-500 dark:text-zinc-400 truncate">@{acc.username}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    const clean = username.trim();
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!/^[a-zA-Z0-9._]{3,30}$/.test(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    const timer = window.setTimeout(async () => {
      setUsernameStatus('checking');
      try {
        const res = await apiRequest<{ available: boolean }>(`/api/auth/check-username/${encodeURIComponent(clean)}`, {
          skipAuth: true,
        });
        setUsernameStatus(res.available ? 'available' : 'taken');
      } catch {
        setUsernameStatus('idle');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!supabase) {
      setError('Supabase is not configured on the frontend.');
      return;
    }
    if (usernameStatus === 'taken' || usernameStatus === 'invalid') {
      setError('Please choose a valid, available username.');
      return;
    }
    setLoading(true);
    const cleanUsername = username.trim().toLowerCase();
    const cleanFullName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    try {
      const regRes = await apiRequest<{ session?: { access_token: string; refresh_token: string } | null }>('/api/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          username: cleanUsername,
          full_name: cleanFullName,
          email: cleanEmail,
          password,
        }),
      });

      if (regRes.session?.access_token && regRes.session?.refresh_token) {
        await supabase.auth.setSession({
          access_token: regRes.session.access_token,
          refresh_token: regRes.session.refresh_token,
        });
        await refreshProfile(regRes.session.access_token);
        setLoading(false);
        navigate('/onboarding');
        return;
      }

      const { data: loginData, error: loginErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (loginErr) {
        setLoading(false);
        setError(loginErr.message);
        return;
      }
      if (loginData.session?.access_token) {
        await refreshProfile(loginData.session.access_token);
      }
      setLoading(false);
      navigate('/onboarding');
      return;
    } catch (regErr: any) {
      // Fallback to direct Supabase client signUp if server register returns 503
      if (!String(regErr?.message || '').includes('SERVICE_ROLE')) {
        setLoading(false);
        setError(regErr?.message || 'Unable to create account.');
        return;
      }
    }

    const { data, error: signUpErr } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/onboarding`,
        data: {
          username: cleanUsername,
          full_name: cleanFullName,
        },
      },
    });
    if (signUpErr) {
      setLoading(false);
      setError(signUpErr.message);
      return;
    }
    if (data.session?.access_token) {
      try {
        await apiRequest('/api/auth/profile', {
          method: 'POST',
          headers: { Authorization: `Bearer ${data.session.access_token}` },
          body: JSON.stringify({
            username: cleanUsername,
            full_name: cleanFullName,
          }),
        });
        await refreshProfile(data.session.access_token);
      } catch (profileErr: any) {
        setLoading(false);
        setError(profileErr.message || 'Account created, but profile setup failed.');
        return;
      }
      setLoading(false);
      navigate('/onboarding');
      return;
    }
    setLoading(false);
    setSuccessMsg(
      'Account created! Please check your email inbox to confirm your address; your profile will activate when you sign in.'
    );
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl ch-glass p-7 sm:p-8 space-y-5">
        <div className="text-center space-y-1.5">
          <Link to="/" className="inline-block">
            <ConnectHubLogo size="md" />
          </Link>
          <h1 className="text-2xl font-bold pt-2 text-slate-900 dark:text-white">Create your account</h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400">Join ConnectHub in seconds</p>
        </div>

        <SupabaseNotice />

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-sm flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Username</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="alex.creative"
                className={`${inputCls} pl-10`}
              />
            </div>
            {usernameStatus === 'available' && <p className="text-xs text-emerald-600 dark:text-emerald-400">✓ Username is available</p>}
            {usernameStatus === 'taken' && <p className="text-xs text-rose-600 dark:text-rose-400">✗ Username is already taken</p>}
            {usernameStatus === 'invalid' && (
              <p className="text-xs text-amber-600 dark:text-amber-400">Use 3–30 letters, numbers, dots, or underscores</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Alex Rivera"
              className={inputCls}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputCls}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className={inputCls}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl ch-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{loading ? 'Creating Account...' : 'Sign Up'}</span>
          </button>
        </form>

        <p className="text-center text-sm text-slate-500 dark:text-zinc-400">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setLoading(true);
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);
    if (resetErr) setError(resetErr.message);
    else setSent(true);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl ch-glass p-7 space-y-5">
        <ConnectHubLogo size="sm" />
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Reset your password</h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
            Enter your email and we&apos;ll send you a recovery link.
          </p>
        </div>
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}
        {sent ? (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-sm">
            Password reset link sent! Check your email inbox.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputCls}
            />
            <button type="submit" disabled={loading} className="w-full py-2.5 rounded-xl ch-btn-primary font-semibold text-sm">
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>
        )}
        <Link to="/login" className="block text-center text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) setError(err.message);
    else {
      setDone(true);
      setTimeout(() => navigate('/login'), 1500);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl ch-glass p-7 space-y-5">
        <ConnectHubLogo size="sm" />
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Choose a new password</h1>
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}
        {done ? (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-sm">
            Password updated! Redirecting to login...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              className={inputCls}
            />
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className={inputCls}
            />
            <button type="submit" className="w-full py-2.5 rounded-xl ch-btn-primary font-semibold text-sm">
              Update Password
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
