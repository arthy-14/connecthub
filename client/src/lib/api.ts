import { supabase } from './supabase';

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '');
const isLocalhostUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawApiUrl);
// Use relative same-origin paths locally so http://localhost:5000 serves UI, API, and WS together
const API_BASE = isLocalhostUrl ? '' : rawApiUrl;

export function isSessionNearExpiry(expiresAt: number | undefined, nowMs = Date.now(), bufferMs = 60_000): boolean {
  return Boolean(expiresAt && expiresAt * 1000 - nowMs < bufferMs);
}

export async function getValidAccessToken(): Promise<string | null> {
  if (!supabase) return null;

  const { data, error } = await supabase.auth.getSession();
  if (error) return null;

  let session = data.session;
  if (!session) return null;

  if (isSessionNearExpiry(session.expires_at)) {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    if (refreshed && !refreshed.error && refreshed.data.session?.access_token) {
      session = refreshed.data.session;
    } else {
      return null;
    }
  }

  return session.access_token || null;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await getValidAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function fetchWithNetworkRetry(url: string, init: RequestInit): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 250));
      }
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : 'Network request failed';
  throw new ApiError(
    /fetch/i.test(msg)
      ? 'Network connection failed while contacting the server. Check that http://localhost:5000 is running.'
      : msg,
    0
  );
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers, ...rest } = options;
  const authHeaders = skipAuth ? {} : await getAuthHeaders();

  const makeRequest = (requestAuthHeaders: Record<string, string>) =>
    fetchWithNetworkRetry(`${API_BASE}${path}`, {
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        ...(headers || {}),
        ...requestAuthHeaders,
      },
    });

  let response = await makeRequest(authHeaders);
  if (!skipAuth && response.status === 401 && supabase) {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    if (refreshed && !refreshed.error && refreshed.data.session?.access_token) {
      response = await makeRequest({
        Authorization: `Bearer ${refreshed.data.session.access_token}`,
      });
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && supabase) {
      await supabase.auth.signOut().catch(() => {});
      throw new ApiError('Your session has expired. Please sign in again.', 401);
    }
    throw new ApiError(data.error || `Request failed (${response.status})`, response.status);
  }
  return data as T;
}

export async function uploadMedia(
  bucket: 'avatars' | 'covers' | 'posts' | 'stories' | 'reels' | 'chat-media',
  file: File
): Promise<{ path: string; url: string; mimeType: string }> {
  const authHeaders = await getAuthHeaders();
  const formData = new FormData();
  formData.append('file', file);

  const makeRequest = (requestAuthHeaders: Record<string, string>) =>
    fetchWithNetworkRetry(`${API_BASE}/api/upload/${bucket}`, {
      method: 'POST',
      headers: {
        ...requestAuthHeaders,
      },
      body: formData,
    });

  let response = await makeRequest(authHeaders);
  if (response.status === 401 && supabase) {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    if (refreshed && !refreshed.error && refreshed.data.session?.access_token) {
      response = await makeRequest({
        Authorization: `Bearer ${refreshed.data.session.access_token}`,
      });
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && supabase) {
      await supabase.auth.signOut().catch(() => {});
      throw new ApiError('Your session has expired. Please sign in again.', 401);
    }
    throw new ApiError(data.error || 'Upload failed', response.status);
  }
  return data;
}
