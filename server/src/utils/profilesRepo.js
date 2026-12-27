import { env, isSupabaseConfigured } from '../config/env.js';
import { getAdminClient, hasCustomProvider } from '../config/supabase.js';

let cachedMeta = null;
let cachedMetaAt = 0;
const META_TTL_MS = 15_000;
const verifiedLowercaseProfiles = new Set();

const ALL_FULL_COLUMNS = [
  'id',
  'username',
  'full_name',
  'email',
  'bio',
  'avatar_url',
  'cover_url',
  'website',
  'interests',
  'is_private',
  'is_verified',
  'is_suspended',
  'onboarding_completed',
  'is_online',
  'last_seen_at',
  'created_at',
  'updated_at',
];

/**
 * Resolves whether the live Supabase database uses `public.profiles` (full schema)
 * or `public."Profiles"` (compact existing table), and inspects available columns
 * without ever hardcoding schema assumptions or creating duplicate tables.
 */
export async function getProfilesMeta(client) {
  if (hasCustomProvider()) {
    return {
      tableName: 'profiles',
      columns: new Set(ALL_FULL_COLUMNS),
      isCompact: false,
    };
  }

  if (cachedMeta && cachedMeta.tableName === 'profiles' && Date.now() - cachedMetaAt < META_TTL_MS) {
    return cachedMeta;
  }

  const probeClients = [client, getAdminClient()].filter(Boolean);
  let openApiDefs = {};

  if (isSupabaseConfigured()) {
    try {
      const key = env.supabaseServiceRoleKey || env.supabaseAnonKey;
      const headers = { apikey: key };
      if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
      const res = await fetch(`${env.supabaseUrl}/rest/v1/`, { headers });
      if (res.ok) {
        const openapi = await res.json();
        openApiDefs = openapi?.definitions || {};
      }
    } catch {
      // Fall back to direct probe below
    }
  }

  // Probe lowercase `public.profiles` first across working clients before checking legacy `public."Profiles"`
  for (const probeClient of probeClients) {
    const rLower = await probeClient.from('profiles').select('id').limit(1);
    if (!rLower.error) {
      const cols = openApiDefs.profiles?.properties
        ? new Set(Object.keys(openApiDefs.profiles.properties))
        : new Set(ALL_FULL_COLUMNS);
      cachedMeta = { tableName: 'profiles', columns: cols, isCompact: !cols.has('onboarding_completed') };
      cachedMetaAt = Date.now();
      return cachedMeta;
    }
  }

  for (const probeClient of probeClients) {
    const rUpper = await probeClient.from('Profiles').select('id').limit(1);
    if (!rUpper.error) {
      const cols = openApiDefs.Profiles?.properties
        ? new Set(Object.keys(openApiDefs.Profiles.properties))
        : new Set(['id', 'username', 'full_name', 'avatar_url', 'bio', 'created_at']);
      // Do not cache legacy 'Profiles' globally so authenticated requests always re-check lowercase 'profiles'
      return { tableName: 'Profiles', columns: cols, isCompact: !cols.has('onboarding_completed') };
    }
  }

  if (openApiDefs.Profiles?.properties) {
    const cols = new Set(Object.keys(openApiDefs.Profiles.properties));
    return { tableName: 'Profiles', columns: cols, isCompact: !cols.has('onboarding_completed') };
  }

  return {
    tableName: 'profiles',
    columns: new Set(ALL_FULL_COLUMNS),
    isCompact: false,
  };
}

export function clearProfilesMetaCache() {
  cachedMeta = null;
}

export function pickExistingColumns(payload, meta) {
  const filtered = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined && meta.columns.has(key)) {
      filtered[key] = value;
    }
  }
  return filtered;
}

export function normalizeProfileRow(row, authUser = null) {
  if (!row) return null;
  const createdAt = row.created_at || new Date().toISOString();
  return {
    id: row.id,
    username: row.username || '',
    full_name: row.full_name || '',
    email: row.email || authUser?.email || '',
    bio: row.bio || '',
    avatar_url: row.avatar_url || '',
    cover_url: row.cover_url || '',
    website: row.website || '',
    interests: Array.isArray(row.interests) ? row.interests : [],
    is_private: Boolean(row.is_private),
    is_verified: Boolean(row.is_verified),
    is_suspended: Boolean(row.is_suspended),
    onboarding_completed:
      row.onboarding_completed !== undefined
        ? Boolean(row.onboarding_completed)
        : Boolean(row.username && row.full_name),
    is_online: row.is_online !== undefined ? Boolean(row.is_online) : true,
    last_seen_at: row.last_seen_at || createdAt,
    created_at: createdAt,
  };
}

export function buildCleanUsername(rawValue, userId) {
  const clean = String(rawValue || '')
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, '');
  if (clean.length >= 3) return clean.slice(0, 30);
  return `user_${String(userId || '').replace(/-/g, '').slice(0, 8)}`;
}

/**
 * Ensures an authenticated Supabase Auth user has a matching row in `profiles` / `Profiles`.
 */
export async function ensureUserProfile(client, authUser, overrides = {}) {
  const meta = await getProfilesMeta(client);
  const adminClient = getAdminClient();
  const candidates = [client, adminClient].filter(Boolean);

  let existing = null;
  let readErr = null;
  for (const reader of candidates) {
    const res = await reader.from(meta.tableName).select('*').eq('id', authUser.id).maybeSingle();
    if (!res.error) {
      existing = res.data;
      readErr = null;
      break;
    }
    readErr = res.error;
  }

  if (readErr) {
    throw new Error(readErr.message);
  }
  if (existing) {
    return { profile: normalizeProfileRow(existing, authUser), meta, created: false };
  }

  const rawUsername =
    overrides.username ||
    authUser.user_metadata?.username ||
    (authUser.email ? authUser.email.split('@')[0] : 'user');

  let candidateUsername = buildCleanUsername(rawUsername, authUser.id);

  const conflictReader = candidates[0];
  const { data: conflict } = await conflictReader
    .from(meta.tableName)
    .select('id')
    .ilike('username', candidateUsername)
    .neq('id', authUser.id)
    .maybeSingle();

  if (conflict) {
    const suffix = `_${String(authUser.id).replace(/-/g, '').slice(0, 6)}`;
    candidateUsername = `${candidateUsername.slice(0, 30 - suffix.length)}${suffix}`;
  }

  const fullName = overrides.full_name ?? authUser.user_metadata?.full_name ?? '';
  const avatarUrl = overrides.avatar_url ?? authUser.user_metadata?.avatar_url ?? '';
  const bio = overrides.bio ?? '';

  const insertPayload = pickExistingColumns(
    {
      id: authUser.id,
      username: candidateUsername,
      full_name: fullName,
      email: authUser.email || '',
      avatar_url: avatarUrl,
      bio,
      onboarding_completed: overrides.onboarding_completed,
    },
    meta
  );

  // Prefer user-scoped client first (respecting RLS), fall back to admin client if needed
  let inserted = null;
  let insertErr = null;
  for (const writer of candidates) {
    const res = await writer.from(meta.tableName).upsert(insertPayload, { onConflict: 'id' }).select('*').single();
    if (!res.error && res.data) {
      inserted = res.data;
      insertErr = null;
      break;
    }
    insertErr = res.error;
  }

  if (insertErr || !inserted) {
    throw new Error(insertErr?.message || 'Failed to create user profile');
  }

  for (const writer of candidates) {
    const res = await writer.from('user_settings').upsert({ user_id: authUser.id }, { onConflict: 'user_id' });
    if (!res.error) break;
  }

  return { profile: normalizeProfileRow(inserted, authUser), meta, created: true };
}

/**
 * Ensures the authenticated user also has a matching row in lowercase `public.profiles`
 * (which `posts`, `comments`, `stories`, `reels`, etc. reference via FK).
 */
export async function ensureLowercaseProfile(client, authUser) {
  if (hasCustomProvider()) {
    return ensureUserProfile(client, authUser);
  }
  if (!authUser?.id) return null;
  if (verifiedLowercaseProfiles.has(authUser.id)) {
    return { verified: true };
  }
  const adminClient = getAdminClient();
  const candidates = [client, adminClient].filter(Boolean);
  if (candidates.length === 0) return null;

  let existing = null;
  let readErr = null;
  for (const reader of candidates) {
    const res = await reader.from('profiles').select('*').eq('id', authUser.id).maybeSingle();
    if (!res.error) {
      existing = res.data;
      readErr = null;
      break;
    }
    readErr = res.error;
  }

  if (readErr) {
    return { error: readErr };
  }
  if (existing) {
    verifiedLowercaseProfiles.add(authUser.id);
    return { profile: normalizeProfileRow(existing, authUser) };
  }

  // Pull any existing details from capitalized public."Profiles" if available
  let legacy = null;
  for (const reader of candidates) {
    const res = await reader.from('Profiles').select('*').eq('id', authUser.id).maybeSingle();
    if (!res.error && res.data) {
      legacy = res.data;
      break;
    }
  }

  const rawUsername =
    legacy?.username ||
    authUser.user_metadata?.username ||
    (authUser.email ? authUser.email.split('@')[0] : 'user');
  let candidateUsername = buildCleanUsername(rawUsername, authUser.id);

  for (const reader of candidates) {
    const { data: conflict, error: conflictErr } = await reader
      .from('profiles')
      .select('id')
      .ilike('username', candidateUsername)
      .neq('id', authUser.id)
      .maybeSingle();
    if (!conflictErr) {
      if (conflict) {
        const suffix = `_${String(authUser.id).replace(/-/g, '').slice(0, 6)}`;
        candidateUsername = `${candidateUsername.slice(0, 30 - suffix.length)}${suffix}`;
      }
      break;
    }
  }

  const insertPayload = {
    id: authUser.id,
    username: candidateUsername,
    full_name: legacy?.full_name || authUser.user_metadata?.full_name || '',
    email: authUser.email || '',
    avatar_url: legacy?.avatar_url || authUser.user_metadata?.avatar_url || '',
    bio: legacy?.bio || '',
    onboarding_completed: true,
  };

  let inserted = null;
  let lastErr = null;
  for (const writer of candidates) {
    const res = await writer.from('profiles').upsert(insertPayload, { onConflict: 'id' }).select('*').single();
    if (!res.error && res.data) {
      inserted = res.data;
      lastErr = null;
      break;
    }
    lastErr = res.error;
  }

  if (lastErr || !inserted) {
    return { error: lastErr || { message: 'Failed to create authenticated user profile' } };
  }

  verifiedLowercaseProfiles.add(authUser.id);
  return { profile: normalizeProfileRow(inserted, authUser) };
}

/**
 * Ensures any target userId (e.g., follow target, chat recipient, call participant)
 * exists in `public.profiles` if they exist in `public."Profiles"` or `auth.users`.
 */
export async function ensureLowercaseProfileById(client, userId) {
  if (!userId || hasCustomProvider()) return { verified: true };
  if (verifiedLowercaseProfiles.has(userId)) return { verified: true };

  const adminClient = getAdminClient();
  const candidates = [client, adminClient].filter(Boolean);
  if (candidates.length === 0) return null;

  let existing = null;
  let readErr = null;
  for (const reader of candidates) {
    const res = await reader.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (!res.error) {
      existing = res.data;
      readErr = null;
      break;
    }
    readErr = res.error;
  }

  if (readErr) return { error: readErr };
  if (existing) {
    verifiedLowercaseProfiles.add(userId);
    return { verified: true };
  }

  let authUser = null;
  if (adminClient?.auth?.admin?.getUserById) {
    const { data: userWrap } = await adminClient.auth.admin.getUserById(userId);
    authUser = userWrap?.user || null;
  }

  if (authUser) {
    return ensureLowercaseProfile(client, authUser);
  }

  let legacy = null;
  for (const reader of candidates) {
    const res = await reader.from('Profiles').select('*').eq('id', userId).maybeSingle();
    if (!res.error && res.data) {
      legacy = res.data;
      break;
    }
  }

  if (!legacy) return null;

  const fallbackAuth = {
    id: userId,
    email: '',
    user_metadata: {
      username: legacy.username,
      full_name: legacy.full_name,
      avatar_url: legacy.avatar_url,
    },
  };
  return ensureLowercaseProfile(client, fallbackAuth);
}

/**
 * Syncs profile edits into lowercase `public.profiles` when `meta.tableName` was `'Profiles'`.
 */
export async function syncToLowercaseProfileIfExists(client, userId, patch) {
  if (!userId || !patch || hasCustomProvider()) return;
  const adminClient = getAdminClient();
  const candidates = [client, adminClient].filter(Boolean);
  const allowed = {};
  for (const key of ALL_FULL_COLUMNS) {
    if (patch[key] !== undefined && key !== 'id' && key !== 'created_at') {
      allowed[key] = patch[key];
    }
  }
  if (Object.keys(allowed).length === 0) return;
  for (const writer of candidates) {
    const res = await writer.from('profiles').update({ ...allowed, updated_at: new Date().toISOString() }).eq('id', userId);
    if (!res.error) break;
  }
}
