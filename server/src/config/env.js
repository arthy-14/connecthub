import dns from 'dns';
import net from 'net';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Prefer IPv4 first and allow sufficient Happy Eyeballs timeout so Node fetch to Supabase never hits UND_ERR_CONNECT_TIMEOUT
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
  net.setDefaultAutoSelectFamilyAttemptTimeout(1500);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

function parseIceServers() {
  const stunRaw = process.env.WEBRTC_STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302';
  const stunUrls = stunRaw
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  const iceServers = stunUrls.length > 0 ? [{ urls: stunUrls }] : [];

  if (process.env.WEBRTC_TURN_URL) {
    const turnConfig = { urls: process.env.WEBRTC_TURN_URL.trim() };
    if (process.env.WEBRTC_TURN_USERNAME) turnConfig.username = process.env.WEBRTC_TURN_USERNAME;
    if (process.env.WEBRTC_TURN_CREDENTIAL) turnConfig.credential = process.env.WEBRTC_TURN_CREDENTIAL;
    iceServers.push(turnConfig);
  }

  return iceServers;
}

const port = Number(process.env.PORT || 5000);
const normalizeOrigin = (val) => String(val || '').trim().replace(/\/$/, '');
const clientUrl = normalizeOrigin(process.env.CLIENT_URL || `http://localhost:${port}`);
const renderExternalUrl = normalizeOrigin(process.env.RENDER_EXTERNAL_URL || '');
const configuredCors = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

const defaultLocalOrigins = [
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
  clientUrl,
  renderExternalUrl,
].filter(Boolean);

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port,
  clientUrl,
  corsOrigins: [...new Set([...defaultLocalOrigins, ...configuredCors])],
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
  supabaseServiceRoleKey:
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_ROLE_KEY || '',
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 300),
  uploadMaxFileSizeMb: Number(process.env.UPLOAD_MAX_FILE_SIZE_MB || 50),
  iceServers: parseIceServers(),
};

export function isSupabaseConfigured() {
  return Boolean(
    env.supabaseUrl &&
      env.supabaseAnonKey &&
      !env.supabaseUrl.includes('your-project-ref') &&
      !env.supabaseAnonKey.includes('your-supabase')
  );
}

export function isSupabaseAdminConfigured() {
  return Boolean(
    isSupabaseConfigured() &&
      env.supabaseServiceRoleKey &&
      !env.supabaseServiceRoleKey.includes('your-supabase')
  );
}
