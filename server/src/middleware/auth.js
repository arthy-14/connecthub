import { createUserClient, getAdminClient } from '../config/supabase.js';
import { ensureLowercaseProfile, getProfilesMeta, normalizeProfileRow } from '../utils/profilesRepo.js';

export function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    }

    const userClient = createUserClient(token);
    if (!userClient) {
      return res.status(503).json({
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_ANON_KEY.',
      });
    }

    const { data, error } = await userClient.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: 'Invalid or expired session token.' });
    }
    if (
      (data.user.aud && data.user.aud !== 'authenticated') ||
      (data.user.role && data.user.role !== 'authenticated')
    ) {
      return res.status(401).json({ error: 'Invalid authenticated session role.' });
    }

    // Check suspension status cleanly across both full `profiles` and compact `Profiles` schemas
    const readers = [userClient, getAdminClient()].filter(Boolean);
    const meta = await getProfilesMeta(userClient);
    let rawProfile = null;
    for (const reader of readers) {
      const resProf = await reader.from(meta.tableName).select('*').eq('id', data.user.id).maybeSingle();
      if (!resProf.error) {
        rawProfile = resProf.data;
        break;
      }
    }

    const profile = normalizeProfileRow(rawProfile, data.user);

    if (profile?.is_suspended) {
      return res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
    }

    // Best-effort sync to lowercase `public.profiles` so foreign keys resolve once DB grants are enabled
    await ensureLowercaseProfile(userClient, data.user).catch(() => null);

    req.user = data.user;
    req.profile = profile || null;
    req.accessToken = token;
    req.supabase = userClient;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function optionalAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      req.user = null;
      req.supabase = createUserClient(null);
      return next();
    }

    const userClient = createUserClient(token);
    if (!userClient) {
      req.user = null;
      req.supabase = null;
      return next();
    }

    const { data } = await userClient.auth.getUser(token);
    req.user = data?.user || null;
    req.accessToken = token;
    req.supabase = userClient;
    return next();
  } catch {
    req.user = null;
    return next();
  }
}

export async function requireAdmin(req, res, next) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const adminClient = getAdminClient();
    const candidates = [adminClient, req.supabase].filter(Boolean);
    if (candidates.length === 0) {
      return res.status(503).json({ error: 'Database client unavailable.' });
    }

    let roleRow = null;
    let workingClient = null;
    for (const cli of candidates) {
      const { data: row, error } = await cli
        .from('admin_roles')
        .select('role')
        .eq('user_id', req.user.id)
        .maybeSingle();
      if (!error) {
        roleRow = row;
        workingClient = cli;
        break;
      }
    }

    if (!roleRow) {
      return res.status(403).json({ error: 'Administrator privileges required.' });
    }

    // Prefer adminClient only if it also has table grants; otherwise use req.supabase
    if (adminClient && workingClient === adminClient) {
      const probe = await adminClient.from('profiles').select('id').limit(1);
      req.adminSupabase = probe.error ? req.supabase : adminClient;
    } else {
      req.adminSupabase = workingClient || req.supabase;
    }
    req.adminRole = roleRow.role;
    return next();
  } catch (err) {
    return next(err);
  }
}
