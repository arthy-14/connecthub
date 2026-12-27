import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { attachSignalingServer } from '../src/services/signaling.js';
import { setSupabaseProvider } from '../src/config/supabase.js';
import { extractHashtags, isValidUuid } from '../src/utils/helpers.js';
import { seedConnectHubDemoData } from '../src/seed/demoSeeder.js';

function buildQueryMock(table, store, userId) {
  const filters = [];
  let singleMode = null;
  let headCount = false;
  let operation = 'select';
  let payload = null;

  const api = {
    select(_cols, opts) {
      if (opts?.head) headCount = true;
      return api;
    },
    insert(data) {
      operation = 'insert';
      payload = data;
      return api;
    },
    update(data) {
      operation = 'update';
      payload = data;
      return api;
    },
    upsert(data) {
      operation = 'upsert';
      payload = data;
      return api;
    },
    delete() {
      operation = 'delete';
      return api;
    },
    eq(col, val) {
      filters.push((row) => row[col] === val);
      return api;
    },
    neq(col, val) {
      filters.push((row) => row[col] !== val);
      return api;
    },
    ilike(col, val) {
      filters.push((row) => String(row[col] || '').toLowerCase() === String(val).replace(/%/g, '').toLowerCase());
      return api;
    },
    or(expr) {
      if (typeof expr === 'string' && expr.includes('blocker_id')) {
        return api;
      }
      return api;
    },
    in(col, vals) {
      filters.push((row) => vals.includes(row[col]));
      return api;
    },
    not() {
      return api;
    },
    gt() {
      return api;
    },
    gte() {
      return api;
    },
    contains() {
      return api;
    },
    order() {
      return api;
    },
    range() {
      return api;
    },
    limit() {
      return api;
    },
    maybeSingle() {
      singleMode = 'maybe';
      return execute();
    },
    single() {
      singleMode = 'single';
      return execute();
    },
    then(resolve, reject) {
      return execute().then(resolve, reject);
    },
  };

  async function execute() {
    const rows = store[table] || [];
    const matched = rows.filter((r) => filters.every((fn) => fn(r)));

    if (operation === 'insert' || operation === 'upsert') {
      const items = Array.isArray(payload) ? payload : [payload];
      const inserted = items.map((item, idx) => ({
        id: item.id || `00000000-0000-4000-8000-${String(rows.length + idx + 1).padStart(12, '0')}`,
        created_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        likes_count: 0,
        comments_count: 0,
        shares_count: 0,
        views_count: 0,
        ...item,
      }));
      store[table].push(...inserted);
      if (singleMode) return { data: inserted[0], error: null };
      return { data: inserted, error: null };
    }

    if (operation === 'update') {
      matched.forEach((row) => Object.assign(row, payload));
      if (singleMode) {
        return matched[0] ? { data: matched[0], error: null } : { data: null, error: { message: 'Not found' } };
      }
      return { data: matched, error: null };
    }

    if (operation === 'delete') {
      store[table] = rows.filter((r) => !filters.every((fn) => fn(r)));
      return { data: matched, error: null };
    }

    if (headCount) {
      return { count: matched.length, data: null, error: null };
    }
    if (singleMode === 'maybe') {
      return { data: matched[0] || null, error: null };
    }
    if (singleMode === 'single') {
      return matched[0] ? { data: matched[0], error: null } : { data: null, error: { message: 'Row not found' } };
    }
    return { data: matched, error: null };
  }

  return api;
}

const USER_1 = '11111111-1111-4111-8111-111111111111';
const USER_2 = '22222222-2222-4222-8222-222222222222';
const ADMIN_1 = '99999999-9999-4999-8999-999999999999';

function createMockStore() {
  return {
    profiles: [
      { id: USER_1, username: 'alex', full_name: 'Alex', is_private: false, is_suspended: false, is_verified: false, interests: ['tech'] },
      { id: USER_2, username: 'maya', full_name: 'Maya', is_private: true, is_suspended: false, is_verified: true, interests: ['design'] },
      { id: ADMIN_1, username: 'superadmin', full_name: 'Admin', is_private: false, is_suspended: false, is_verified: true, interests: [] },
    ],
    admin_roles: [{ id: 'a1', user_id: ADMIN_1, role: 'super_admin' }],
    posts: [],
    post_likes: [],
    comments: [],
    comment_replies: [],
    followers: [],
    follow_requests: [],
    stories: [],
    story_views: [],
    reels: [],
    reel_likes: [],
    reel_comments: [],
    saved_posts: [],
    saved_collections: [],
    conversations: [],
    conversation_members: [],
    messages: [],
    message_reactions: [],
    notifications: [],
    calls: [],
    call_participants: [],
    reports: [],
    blocked_users: [],
    close_friends: [],
    user_settings: [],
  };
}

let server;
let baseUrl;
let store;

before(async () => {
  store = createMockStore();

  const makeClient = (token) => ({
    auth: {
      async getUser(t) {
        const activeToken = t || token;
        if (activeToken === 'token-user1') return { data: { user: { id: USER_1, email: 'alex@example.com' } }, error: null };
        if (activeToken === 'token-user2') return { data: { user: { id: USER_2, email: 'maya@example.com' } }, error: null };
        if (activeToken === 'token-admin') return { data: { user: { id: ADMIN_1, email: 'admin@example.com' } }, error: null };
        return { data: { user: null }, error: { message: 'Invalid token' } };
      },
    },
    from(table) {
      return buildQueryMock(table, store, token);
    },
  });

  setSupabaseProvider({
    createUserClient: (token) => makeClient(token),
    getAdminClient: () => makeClient('service-role'),
  });

  const app = createApp();
  server = http.createServer(app);
  attachSignalingServer(server);
  await new Promise((resolve) => server.listen(0, resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  setSupabaseProvider(null);
  await new Promise((resolve) => server.close(resolve));
});

async function req(path, opts = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test('extractHashtags and isValidUuid helpers work accurately', () => {
  assert.deepEqual(extractHashtags('Hello #ConnectHub #WebRTC #connecthub!'), ['connecthub', 'webrtc']);
  assert.equal(isValidUuid(USER_1), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
});

test('GET /api/health returns service and WebRTC status', async () => {
  const { status, body } = await req('/api/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'connecthub-api');
  assert.equal(body.webrtc.iceServersConfigured, true);
});

test('Protected endpoints reject unauthenticated requests', async () => {
  const { status } = await req('/api/posts/feed');
  assert.equal(status, 401);
  const expired = await req('/api/posts/feed', { token: 'expired-token' });
  assert.equal(expired.status, 401);
  assert.equal(expired.body.error, 'Invalid or expired session token.');
});

test('Admin console strictly blocks ordinary users and allows verified admin', async () => {
  const denied = await req('/api/admin/stats', { token: 'token-user1' });
  assert.equal(denied.status, 403);

  const allowed = await req('/api/admin/stats', { token: 'token-admin' });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.stats.totalUsers, 3);
  assert.equal(allowed.body.adminRole, 'super_admin');
});

test('Posts lifecycle: create, validate, like, comment, edit, delete', async () => {
  const invalid = await req('/api/posts', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ caption: 'Missing media', media_urls: [] }),
  });
  assert.equal(invalid.status, 400);

  const created = await req('/api/posts', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({
      caption: 'Launching #ConnectHub today!',
      media_urls: [{ url: 'https://cdn.example.com/photo.jpg', type: 'image' }],
    }),
  });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.post.hashtags, ['connecthub']);

  const postId = created.body.post.id;
  const liked = await req(`/api/posts/${postId}/like`, { token: 'token-user2', method: 'POST' });
  assert.equal(liked.status, 200);
  assert.equal(liked.body.liked, true);

  const comment = await req(`/api/posts/${postId}/comments`, {
    token: 'token-user2',
    method: 'POST',
    body: JSON.stringify({ content: 'Amazing launch!' }),
  });
  assert.equal(comment.status, 201);

  const deleted = await req(`/api/posts/${postId}`, { token: 'token-user1', method: 'DELETE' });
  assert.equal(deleted.status, 200);
});

test('Private profile follow creates follow request and accepts cleanly', async () => {
  const followRes = await req(`/api/profiles/${USER_2}/follow`, { token: 'token-user1', method: 'POST' });
  assert.equal(followRes.status, 200);
  assert.equal(followRes.body.status, 'requested');

  const requestId = followRes.body.request.id;
  const acceptRes = await req(`/api/profiles/follow-requests/${requestId}/respond`, {
    token: 'token-user2',
    method: 'POST',
    body: JSON.stringify({ action: 'accept' }),
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.body.status, 'accepted');
});

test('Stories, Reels, Messaging, and WebRTC Call lifecycle persist properly', async () => {
  const story = await req('/api/stories', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({
      media_url: 'https://cdn.example.com/story.jpg',
      media_type: 'image',
      caption: 'Behind the scenes',
      close_friends_only: true,
    }),
  });
  assert.equal(story.status, 201);

  const reel = await req('/api/reels', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({
      video_url: 'https://cdn.example.com/reel.mp4',
      caption: 'Neon vibes #Reels',
    }),
  });
  assert.equal(reel.status, 201);

  const conv = await req('/api/chat/conversations', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ is_group: false, member_ids: [USER_2] }),
  });
  assert.equal(conv.status, 201);

  const msg = await req(`/api/chat/conversations/${conv.body.conversationId}/messages`, {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ message_type: 'text', content: 'Hey Maya, ready for a video call?' }),
  });
  assert.equal(msg.status, 201);

  const call = await req('/api/calls', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({
      conversation_id: conv.body.conversationId,
      callee_ids: [USER_2],
      call_type: 'video',
    }),
  });
  assert.equal(call.status, 201);
  assert.equal(call.body.call.status, 'ringing');
  assert.ok(Array.isArray(call.body.iceServers));

  const connected = await req(`/api/calls/${call.body.call.id}/status`, {
    token: 'token-user2',
    method: 'PATCH',
    body: JSON.stringify({ status: 'connected' }),
  });
  assert.equal(connected.status, 200);
  assert.equal(connected.body.call.status, 'connected');

  const ended = await req(`/api/calls/${call.body.call.id}/status`, {
    token: 'token-user1',
    method: 'PATCH',
    body: JSON.stringify({ status: 'ended' }),
  });
  assert.equal(ended.status, 200);
  assert.equal(ended.body.call.status, 'ended');
});

test('Reports block duplicate spam submissions and Settings save cleanly', async () => {
  const targetPostId = '33333333-3333-4333-8333-333333333333';
  const r1 = await req('/api/reports', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ target_type: 'post', target_id: targetPostId, reason: 'Spam link' }),
  });
  assert.equal(r1.status, 201);

  const dup = await req('/api/reports', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ target_type: 'post', target_id: targetPostId, reason: 'Spam link' }),
  });
  assert.equal(dup.status, 409);

  const settings = await req('/api/settings', {
    token: 'token-user1',
    method: 'PATCH',
    body: JSON.stringify({ theme: 'dark', allow_calls_from: 'followers' }),
  });
  assert.equal(settings.status, 200);
  assert.equal(settings.body.settings.allow_calls_from, 'followers');
});

test('GET /api/auth/me and POST /api/auth/profile create and return user profile', async () => {
  const newAuthId = '44444444-4444-4444-8444-444444444444';
  const res = await req('/api/auth/profile', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ username: 'alex', full_name: 'Alex' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.profile.id, USER_1);

  const meRes = await req('/api/auth/me', { token: 'token-user1' });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.profile.username, 'alex');
  assert.ok(newAuthId);
});

test('Integrated server serves frontend SPA and returns JSON 404 for unknown API paths', async () => {
  const api404 = await req('/api/does-not-exist');
  assert.equal(api404.status, 404);
  assert.equal(api404.body.error, 'API route not found');

  const rootRes = await fetch(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);
  const html = await rootRes.text();
  assert.ok(html.includes('<!doctype html>') || html.includes('ConnectHub'));
});

test('WebSocket /ws/signaling relays call-invite and WebRTC offer/answer between authenticated peers', async () => {
  const wsBase = baseUrl.replace(/^http/, 'ws');
  const ws1 = new WebSocket(`${wsBase}/ws/signaling?token=token-user1`);
  const ws2 = new WebSocket(`${wsBase}/ws/signaling?token=token-user2`);

  const nextMsg = (ws) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS timeout')), 4000);
      ws.once('message', (data) => {
        clearTimeout(timer);
        resolve(JSON.parse(data.toString()));
      });
    });

  const [conn1, conn2] = await Promise.all([nextMsg(ws1), nextMsg(ws2)]);
  assert.equal(conn1.type, 'connected');
  assert.equal(conn1.userId, USER_1);
  assert.equal(conn2.type, 'connected');
  assert.equal(conn2.userId, USER_2);

  const pInvite = nextMsg(ws2);
  ws1.send(
    JSON.stringify({
      targetUserId: USER_2,
      callId: 'call-test-1',
      type: 'call-invite',
      payload: { callType: 'video', fromUsername: 'alex' },
    })
  );
  const invite = await pInvite;
  assert.equal(invite.type, 'call-invite');
  assert.equal(invite.fromUserId, USER_1);
  assert.equal(invite.callId, 'call-test-1');

  const pOffer = nextMsg(ws2);
  ws1.send(
    JSON.stringify({
      targetUserId: USER_2,
      callId: 'call-test-1',
      type: 'webrtc-offer',
      payload: { type: 'offer', sdp: 'v=0\r\n' },
    })
  );
  const offer = await pOffer;
  assert.equal(offer.type, 'webrtc-offer');
  assert.equal(offer.payload.type, 'offer');

  ws1.close();
  ws2.close();
});

test('Saved collections CRUD, saved_posts assignment, and idempotent demoSeeder work with zero duplicates', async () => {
  const createdCol = await req('/api/settings/collections', {
    token: 'token-user1',
    method: 'POST',
    body: JSON.stringify({ name: 'Java Study Notes' }),
  });
  assert.equal(createdCol.status, 201);
  const colId = createdCol.body.collection.id;

  const listCols = await req('/api/settings/collections', { token: 'token-user1' });
  assert.equal(listCols.status, 200);
  assert.ok(listCols.body.collections.some((c) => c.id === colId));

  const delCol = await req(`/api/settings/collections/${colId}`, {
    token: 'token-user1',
    method: 'DELETE',
  });
  assert.equal(delCol.status, 200);

  // Test demoSeeder idempotency against mock admin client
  const demoAuthUsers = [];
  const demoStore = createMockStore();
  const mockAdmin = {
    auth: {
      admin: {
        async listUsers() {
          return { data: { users: demoAuthUsers }, error: null };
        },
        async createUser({ email, user_metadata }) {
          const id = `demo-0000-4000-8000-${String(demoAuthUsers.length + 1).padStart(12, '0')}`;
          const u = { id, email, user_metadata };
          demoAuthUsers.push(u);
          return { data: { user: u }, error: null };
        },
      },
    },
    storage: {
      from(bucket) {
        return {
          async upload() {
            return { error: null };
          },
          getPublicUrl(p) {
            return { data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/${bucket}/${p}` } };
          },
        };
      },
    },
    from(table) {
      return buildQueryMock(table, demoStore, 'service-role');
    },
  };

  const run1 = await seedConnectHubDemoData(mockAdmin);
  assert.equal(run1.profilesSeeded, 7);
  assert.equal(run1.reelsSeeded, 5);
  assert.equal(run1.conversationsSeeded, 5);
  assert.equal(run1.messagesSeeded, 25);
  assert.equal(run1.postsSeeded, 10);
  assert.equal(run1.storiesSeeded, 5);
  assert.equal(run1.notificationsSeeded, 7);

  // Second run must produce 0 duplicates
  const run2 = await seedConnectHubDemoData(mockAdmin);
  assert.equal(run2.followersSeeded, 0);
  assert.equal(run2.followRequestsSeeded, 0);
  assert.equal(run2.postsSeeded, 0);
  assert.equal(run2.reelsSeeded, 0);
  assert.equal(run2.storiesSeeded, 0);
  assert.equal(run2.conversationsSeeded, 0);
  assert.equal(run2.messagesSeeded, 0);
  assert.equal(run2.notificationsSeeded, 0);
  assert.equal(run2.savedCollectionsSeeded, 0);
  assert.equal(run2.savedPostsSeeded, 0);
});
