import { createClient } from '@supabase/supabase-js';
import { env, isSupabaseAdminConfigured, isSupabaseConfigured } from './env.js';

let customProvider = null;

const TRANSIENT_FETCH_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ECONNREFUSED',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
]);

async function resilientSupabaseFetch(input, init = {}) {
  const maxAttempts = 3;
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      if (init.signal) {
        init.signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
      try {
        return await fetch(input, { ...init, signal: controller.signal });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      lastError = err;
      const code = err?.cause?.code || err?.code || '';
      const isTransient =
        attempt < maxAttempts &&
        (err?.name === 'AbortError' ||
          TRANSIENT_FETCH_CODES.has(code) ||
          /fetch failed|network|socket|timeout|reset/i.test(String(err?.message || '')));
      if (!isTransient) throw err;
      await new Promise((r) => setTimeout(r, attempt * 200));
    }
  }
  throw lastError;
}

/**
 * Allows tests to inject a mock Supabase client factory without altering production code paths.
 */
export function hasCustomProvider() {
  return Boolean(customProvider);
}

export function setSupabaseProvider(provider) {
  customProvider = provider;
}

export function createUserClient(accessToken) {
  if (customProvider?.createUserClient) {
    return customProvider.createUserClient(accessToken);
  }
  if (!isSupabaseConfigured()) return null;

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: resilientSupabaseFetch,
      ...(accessToken
        ? {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        : {}),
    },
  });
}

let cachedAdminClient = null;

export function getAdminClient() {
  if (customProvider?.getAdminClient) {
    return customProvider.getAdminClient();
  }
  if (!isSupabaseAdminConfigured()) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        fetch: resilientSupabaseFetch,
      },
    });
  }
  return cachedAdminClient;
}
