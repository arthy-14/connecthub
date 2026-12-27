import { env, isSupabaseConfigured } from '../config/env.js';
import { getAdminClient, hasCustomProvider } from '../config/supabase.js';

let cachedTables = null;
let cachedAt = 0;
let cachedSchemaDefs = null;
let cachedSchemaAt = 0;
let cachedUserAccess = new Map();
let cachedUserAccessAt = 0;
const TTL_MS = 15_000;

export async function getSchemaDefinitions() {
  if (hasCustomProvider()) {
    return new Set([
      'profiles',
      'saved_collections',
      'saved_posts',
      'posts',
      'post_likes',
      'comments',
      'comment_replies',
      'followers',
      'follow_requests',
      'stories',
      'story_views',
      'reels',
      'reel_likes',
      'reel_comments',
      'conversations',
      'conversation_members',
      'messages',
      'message_reactions',
      'notifications',
      'calls',
      'call_participants',
      'reports',
      'blocked_users',
      'close_friends',
      'user_settings',
      'admin_roles',
    ]);
  }

  if (cachedSchemaDefs && Date.now() - cachedSchemaAt < TTL_MS) {
    return cachedSchemaDefs;
  }

  if (isSupabaseConfigured()) {
    try {
      const key = env.supabaseServiceRoleKey || env.supabaseAnonKey;
      const headers = { apikey: key };
      if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
      const res = await fetch(`${env.supabaseUrl}/rest/v1/`, { headers });
      if (res.ok) {
        const openapi = await res.json();
        cachedSchemaDefs = new Set(Object.keys(openapi?.definitions || {}));
        cachedSchemaAt = Date.now();
        return cachedSchemaDefs;
      }
    } catch {
      // fall through
    }
  }
  return new Set();
}

export async function isTableInSchema(tableName) {
  const defs = await getSchemaDefinitions();
  return defs.has(tableName);
}

/**
 * Inspects available public tables in Supabase OpenAPI schema so routes gracefully handle
 * minor singular/plural table naming differences (e.g. `saved_collections` vs `saved_collection`,
 * `profiles` vs `Profiles`) without creating duplicate tables.
 */
export async function getAvailableTables(client) {
  if (hasCustomProvider()) {
    return new Set([
      'profiles',
      'saved_collections',
      'saved_posts',
      'posts',
      'post_likes',
      'comments',
      'comment_replies',
      'followers',
      'follow_requests',
      'stories',
      'story_views',
      'reels',
      'reel_likes',
      'reel_comments',
      'conversations',
      'conversation_members',
      'messages',
      'message_reactions',
      'notifications',
      'calls',
      'call_participants',
      'reports',
      'blocked_users',
      'close_friends',
      'user_settings',
      'admin_roles',
    ]);
  }

  if (cachedTables && Date.now() - cachedAt < TTL_MS) {
    return cachedTables;
  }

  const probe = getAdminClient() || client;
  const defs = await getSchemaDefinitions();
  const openApiNames = [...defs];

  const candidates = openApiNames.length > 0
    ? openApiNames
    : [
        'profiles',
        'Profiles',
        'posts',
        'post_likes',
        'comments',
        'comment_replies',
        'stories',
        'story_views',
        'reels',
        'reel_likes',
        'reel_comments',
        'followers',
        'follow_requests',
        'conversations',
        'conversation_members',
        'messages',
        'message_reactions',
        'notifications',
        'calls',
        'call_participants',
        'reports',
        'blocked_users',
        'close_friends',
        'user_settings',
        'admin_roles',
        'saved_collections',
        'saved_collection',
        'saved_posts',
      ];

  const usable = new Set();
  if (probe) {
    await Promise.all(
      candidates.map(async (name) => {
        const { error } = await probe.from(name).select('id').limit(1);
        if (!error) {
          usable.add(name);
        }
      })
    );
    cachedTables = usable;
    cachedAt = Date.now();
    return usable;
  }

  return usable;
}

export async function resolveSavedCollectionTable(client) {
  const tables = await getAvailableTables(client);
  if (tables.has('saved_collections')) return 'saved_collections';
  if (tables.has('saved_collection')) return 'saved_collection';
  const defs = await getSchemaDefinitions();
  if (defs.has('saved_collections')) return 'saved_collections';
  if (defs.has('saved_collection')) return 'saved_collection';
  return 'saved_collections';
}

export async function isTableMissingFromSchema(tableName) {
  if (hasCustomProvider()) return false;
  if (isSupabaseConfigured()) return false;
  return !(await isTableInSchema(tableName));
}

export function handleSupabaseRouteError(res, error, tableName = 'records') {
  const msg = error?.message || 'Database operation failed';
  if (error?.code === '42501' || /permission denied/i.test(msg)) {
    clearTableCache();
    return res.status(403).json({
      error: `Database permission denied for table public.${tableName} (code 42501). Run supabase/FIX_PERMISSIONS_AND_SCHEMA.sql once in Supabase Dashboard -> SQL Editor.`,
    });
  }
  if (error?.code === '23503') {
    return res.status(400).json({
      error: `Database foreign key error on public.${tableName}: ${msg}`,
    });
  }
  return res.status(400).json({ error: msg });
}

export async function hasTable(client, tableName) {
  if (hasCustomProvider()) return true;
  const tables = await getAvailableTables(client);
  if (!tables.has(tableName)) {
    // Re-probe directly once in case SQL GRANTs were just applied inside the cache window
    const probe = getAdminClient() || client;
    if (probe) {
      const { error } = await probe.from(tableName).select('id').limit(1);
      if (!error) {
        tables.add(tableName);
      } else {
        return false;
      }
    } else {
      return false;
    }
  }

  const admin = getAdminClient();
  if (!client || client === admin) return true;

  if (Date.now() - cachedUserAccessAt >= TTL_MS) {
    cachedUserAccess = new Map();
    cachedUserAccessAt = Date.now();
  }
  if (cachedUserAccess.get(tableName) === true) {
    return true;
  }
  const { error } = await client.from(tableName).select('id').limit(1);
  const ok = !error;
  if (ok) {
    cachedUserAccess.set(tableName, true);
  }
  return ok;
}

/**
 * Checks whether the current user JWT client can actually access the table
 * (returns false if table grants/policies deny access with 42501).
 */
export async function canAccessTable(userClient, tableName) {
  return hasTable(userClient, tableName);
}

export function clearTableCache() {
  cachedTables = null;
  cachedAt = 0;
  cachedSchemaDefs = null;
  cachedSchemaAt = 0;
  cachedUserAccess = new Map();
  cachedUserAccessAt = 0;
}
