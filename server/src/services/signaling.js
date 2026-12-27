import { WebSocketServer } from 'ws';
import { createUserClient } from '../config/supabase.js';

const globalClientsByUser = new Map();

/**
 * Sends a real-time JSON event over /ws/signaling to all connected sockets for the given user IDs.
 */
export function emitToUsers(userIds, payload) {
  const raw = JSON.stringify(payload);
  for (const uid of userIds || []) {
    const sockets = globalClientsByUser.get(uid);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        sock.send(raw);
      }
    }
  }
}

/**
 * Attaches an authenticated WebRTC signaling server at /ws/signaling.
 * Relays SDP offers/answers, ICE candidates, and call control events between connected peers.
 */
export function attachSignalingServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/signaling' });
  const clientsByUser = globalClientsByUser;

  function registerSocket(userId, ws) {
    if (!clientsByUser.has(userId)) {
      clientsByUser.set(userId, new Set());
    }
    clientsByUser.get(userId).add(ws);
  }

  function unregisterSocket(userId, ws) {
    const set = clientsByUser.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) clientsByUser.delete(userId);
  }

  function sendToUser(targetUserId, payload) {
    const sockets = clientsByUser.get(targetUserId);
    if (!sockets || sockets.size === 0) return false;
    const raw = JSON.stringify(payload);
    let delivered = false;
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        sock.send(raw);
        delivered = true;
      }
    }
    return delivered;
  }

  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(4001, 'Missing authentication token');
        return;
      }

      const supabase = createUserClient(token);
      if (!supabase) {
        ws.close(4002, 'Supabase not configured');
        return;
      }

      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) {
        ws.close(4003, 'Invalid authentication token');
        return;
      }

      const userId = data.user.id;
      ws.userId = userId;
      registerSocket(userId, ws);

      ws.send(JSON.stringify({ type: 'connected', userId }));

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          const { targetUserId, callId, type, payload } = msg;
          if (!targetUserId || !type) return;

          const allowedTypes = new Set([
            'call-invite',
            'call-accept',
            'call-reject',
            'call-end',
            'webrtc-offer',
            'webrtc-answer',
            'webrtc-ice',
          ]);

          if (!allowedTypes.has(type)) return;

          const delivered = sendToUser(targetUserId, {
            type,
            callId,
            fromUserId: userId,
            payload: payload || null,
          });

          if (!delivered && type === 'call-invite') {
            ws.send(
              JSON.stringify({
                type: 'peer-offline',
                callId,
                targetUserId,
              })
            );
          }
        } catch {
          // Ignore malformed signaling payloads
        }
      });

      ws.on('close', () => {
        unregisterSocket(userId, ws);
      });
    } catch {
      ws.close(4000, 'Signaling authentication error');
    }
  });

  return wss;
}
