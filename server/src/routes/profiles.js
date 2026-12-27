import { Router } from 'express';
import { z } from 'zod';
import { getAdminClient } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getDemoStore, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { emitToUsers } from '../services/signaling.js';
import { createNotification } from '../utils/helpers.js';
import {
  ensureLowercaseProfile,
  ensureLowercaseProfileById,
  ensureUserProfile,
  getProfilesMeta,
  normalizeProfileRow,
  pickExistingColumns,
  syncToLowercaseProfileIfExists,
} from '../utils/profilesRepo.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

async function syncProfileFieldsToStore(userId, authUser, baseProfile, rawPatch) {
  if (!baseProfile) return baseProfile;
  const store = getDemoStore();
  const existing = getStoreProfile(userId, authUser) || {};
  const merged = {
    ...existing,
    ...baseProfile,
    ...rawPatch,
    id: userId,
  };
  store.profilesById[userId] = merged;
  persistDemoStore();
  return merged;
}

const updateProfileSchema = z.object({
  username: z.string().regex(/^[a-zA-Z0-9._]{3,30}$/).optional(),
  full_name: z.string().min(1).max(80).optional(),
  bio: z.string().max(500).optional(),
  website: z.string().max(200).optional(),
  avatar_url: z.string().max(500).optional(),
  cover_url: z.string().max(500).optional(),
  is_private: z.boolean().optional(),
  interests: z.array(z.string().max(32)).max(12).optional(),
  is_online: z.boolean().optional(),
});

router.get(
  '/me/follow-requests',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('follow_requests')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const requests = store.follow_requests
        .filter((r) => r.target_id === req.user.id && r.status === 'pending')
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .map((r) => ({ ...r, requester: getStoreProfile(r.requester_id) }));
      return res.json({ requests });
    }

    const { data, error } = await req.supabase
      .from('follow_requests')
      .select('id, status, created_at, requester:profiles!follow_requests_requester_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .eq('target_id', req.user.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) return handleSupabaseRouteError(res, error, 'follow_requests');
    res.json({ requests: data || [] });
  })
);

router.patch(
  '/me',
  requireAuth,
  validateBody(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const { meta } = await ensureUserProfile(req.supabase, req.user);
    const rawPayload = { ...req.validatedBody };
    if (rawPayload.is_online !== undefined) {
      rawPayload.last_seen_at = new Date().toISOString();
    }

    if (rawPayload.username) {
      const reader = getAdminClient() || req.supabase;
      const { data: conflict } = await reader
        .from(meta.tableName)
        .select('id')
        .ilike('username', rawPayload.username)
        .neq('id', req.user.id)
        .maybeSingle();
      if (conflict) return res.status(409).json({ error: 'Username already taken' });
    }

    const payload = pickExistingColumns(rawPayload, meta);

    if (Object.keys(payload).length === 0) {
      const { data: current } = await (getAdminClient() || req.supabase)
        .from(meta.tableName)
        .select('*')
        .eq('id', req.user.id)
        .single();
      const base = normalizeProfileRow(current, req.user);
      const merged = await syncProfileFieldsToStore(req.user.id, req.user, base, rawPayload);
      return res.json({ profile: merged });
    }

    let { data, error } = await req.supabase
      .from(meta.tableName)
      .update(payload)
      .eq('id', req.user.id)
      .select('*')
      .single();

    if (error && getAdminClient()) {
      const adminRes = await getAdminClient()
        .from(meta.tableName)
        .update(payload)
        .eq('id', req.user.id)
        .select('*')
        .single();
      data = adminRes.data;
      error = adminRes.error;
    }

    if (error) return handleSupabaseRouteError(res, error, 'close_friends');
    if (meta.tableName !== 'profiles') {
      await syncToLowercaseProfileIfExists(req.supabase, req.user.id, rawPayload).catch(() => null);
    }
    const merged = await syncProfileFieldsToStore(req.user.id, req.user, normalizeProfileRow(data, req.user), rawPayload);
    res.json({ profile: merged });
  })
);

router.get(
  '/:username',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { username } = req.params;
    const reader = req.supabase || getAdminClient();
    const meta = await getProfilesMeta(reader);

    const { data: matchedProfiles, error } = await reader
      .from(meta.tableName)
      .select('*')
      .ilike('username', username)
      .limit(5);

    const store = getDemoStore();
    const rawProfile =
      (matchedProfiles || []).find((p) => p.id === req.user.id) ||
      (matchedProfiles || []).find((p) => Boolean(store.profilesById[p.id])) ||
      (matchedProfiles || [])[0] ||
      null;

    if (error || !rawProfile) {
      return res.status(404).json({ error: 'User not found' });
    }

    const profile = normalizeProfileRow(rawProfile);

    if (await isTableMissingFromSchema('followers')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const demoOverride = getStoreProfile(profile.id);
      const mergedProfile = demoOverride
        ? {
            ...profile,
            ...demoOverride,
            bio: profile.bio || demoOverride.bio,
            avatar_url: profile.avatar_url || demoOverride.avatar_url,
          }
        : profile;
      const followersCount = store.followers.filter((f) => f.following_id === profile.id).length;
      const followingCount = store.followers.filter((f) => f.follower_id === profile.id).length;
      const isFollowing = store.followers.some((f) => f.follower_id === req.user.id && f.following_id === profile.id);
      const pendingReq = store.follow_requests.find(
        (r) => r.requester_id === req.user.id && r.target_id === profile.id
      );
      const isCloseFriend = store.close_friends.some((c) => c.user_id === req.user.id && c.friend_id === profile.id);
      const isBlocked = store.blocked_users.some((b) => b.blocker_id === req.user.id && b.blocked_id === profile.id);
      const canViewContent = profile.id === req.user.id || !mergedProfile.is_private || isFollowing;
      const posts = canViewContent
        ? store.posts
            .filter((p) => p.user_id === profile.id && !p.is_archived)
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        : [];
      const reels = canViewContent
        ? store.reels
            .filter((r) => r.user_id === profile.id)
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        : [];
      return res.json({
        profile: mergedProfile,
        stats: { followers: followersCount, following: followingCount, posts: posts.length },
        relationship: {
          isOwnProfile: profile.id === req.user.id,
          isFollowing,
          followRequestStatus: pendingReq?.status || null,
          isCloseFriend,
          isBlocked,
          canViewContent,
        },
        posts,
        reels,
      });
    }

    const [followersRes, followingRes, isFollowingRes, reqRes, closeFriendRes, blockRes] = await Promise.all([
      req.supabase.from('followers').select('*', { count: 'exact', head: true }).eq('following_id', profile.id),
      req.supabase.from('followers').select('*', { count: 'exact', head: true }).eq('follower_id', profile.id),
      req.supabase.from('followers').select('id').eq('follower_id', req.user.id).eq('following_id', profile.id).maybeSingle(),
      req.supabase.from('follow_requests').select('id, status').eq('requester_id', req.user.id).eq('target_id', profile.id).maybeSingle(),
      req.supabase.from('close_friends').select('id').eq('user_id', req.user.id).eq('friend_id', profile.id).maybeSingle(),
      req.supabase.from('blocked_users').select('id').eq('blocker_id', req.user.id).eq('blocked_id', profile.id).maybeSingle(),
    ]);

    const firstErr = [followersRes.error, followingRes.error, isFollowingRes.error, reqRes.error, closeFriendRes.error, blockRes.error].find(Boolean);
    if (firstErr) {
      return handleSupabaseRouteError(res, firstErr, 'followers');
    }

    const canViewContent = profile.id === req.user.id || !profile.is_private || Boolean(isFollowingRes.data);

    let posts = [];
    let reels = [];
    if (canViewContent) {
      const [postsRes, reelsRes] = await Promise.all([
        req.supabase
          .from('posts')
          .select('*, post_likes(id), comments(id)')
          .eq('user_id', profile.id)
          .eq('is_archived', false)
          .order('created_at', { ascending: false }),
        req.supabase
          .from('reels')
          .select('*, reel_likes(id), reel_comments(id)')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false }),
      ]);
      if (postsRes.error) return handleSupabaseRouteError(res, postsRes.error, 'posts');
      if (reelsRes.error) return handleSupabaseRouteError(res, reelsRes.error, 'reels');
      posts = (postsRes.data || []).map((p) => ({
        ...p,
        likes_count: Math.max(p.likes_count || 0, (p.post_likes || []).length),
        comments_count: Math.max(p.comments_count || 0, (p.comments || []).length),
      }));
      reels = (reelsRes.data || []).map((r) => ({
        ...r,
        likes_count: Math.max(r.likes_count || 0, (r.reel_likes || []).length),
        comments_count: Math.max(r.comments_count || 0, (r.reel_comments || []).length),
      }));
    }

    res.json({
      profile,
      stats: {
        followers: followersRes.count || 0,
        following: followingRes.count || 0,
        posts: posts.length,
      },
      relationship: {
        isOwnProfile: profile.id === req.user.id,
        isFollowing: Boolean(isFollowingRes.data),
        followRequestStatus: reqRes.data?.status || null,
        isCloseFriend: Boolean(closeFriendRes.data),
        isBlocked: Boolean(blockRes.data),
        canViewContent,
      },
      posts,
      reels,
    });
  })
);

async function attachFollowState(supabase, viewerId, users) {
  const list = (users || []).filter(Boolean);
  if (list.length === 0) return [];
  const ids = list.map((u) => u.id);
  const [followingRes, reqRes] = await Promise.all([
    supabase.from('followers').select('following_id').eq('follower_id', viewerId).in('following_id', ids),
    supabase.from('follow_requests').select('target_id, status').eq('requester_id', viewerId).in('target_id', ids),
  ]);
  const followingSet = new Set((followingRes.data || []).map((r) => r.following_id));
  const reqMap = new Map((reqRes.data || []).map((r) => [r.target_id, r.status]));
  return list.map((u) => ({
    ...u,
    is_followed_by_me: followingSet.has(u.id),
    follow_request_status: reqMap.get(u.id) || null,
  }));
}

router.get(
  '/:id/followers',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('followers')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const rows = store.followers
        .filter((f) => f.following_id === req.params.id)
        .map((f) => getStoreProfile(f.follower_id))
        .filter(Boolean)
        .map((u) => ({
          ...u,
          is_followed_by_me: store.followers.some((f) => f.follower_id === req.user.id && f.following_id === u.id),
          follow_request_status:
            store.follow_requests.find((r) => r.requester_id === req.user.id && r.target_id === u.id)?.status || null,
        }));
      return res.json({ users: rows });
    }

    const { data, error } = await req.supabase
      .from('followers')
      .select('created_at, user:profiles!followers_follower_id_fkey(id, username, full_name, avatar_url, is_verified, is_private)')
      .eq('following_id', req.params.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) return handleSupabaseRouteError(res, error, 'followers');
    const users = await attachFollowState(req.supabase, req.user.id, (data || []).map((r) => r.user));
    res.json({ users });
  })
);

router.get(
  '/:id/following',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('followers')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const rows = store.followers
        .filter((f) => f.follower_id === req.params.id)
        .map((f) => getStoreProfile(f.following_id))
        .filter(Boolean)
        .map((u) => ({
          ...u,
          is_followed_by_me: store.followers.some((f) => f.follower_id === req.user.id && f.following_id === u.id),
          follow_request_status:
            store.follow_requests.find((r) => r.requester_id === req.user.id && r.target_id === u.id)?.status || null,
        }));
      return res.json({ users: rows });
    }

    const { data, error } = await req.supabase
      .from('followers')
      .select('created_at, user:profiles!followers_following_id_fkey(id, username, full_name, avatar_url, is_verified, is_private)')
      .eq('follower_id', req.params.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) return handleSupabaseRouteError(res, error, 'followers');
    const users = await attachFollowState(req.supabase, req.user.id, (data || []).map((r) => r.user));
    res.json({ users });
  })
);

router.post(
  '/:id/follow',
  requireAuth,
  asyncHandler(async (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot follow yourself' });
    }

    const reader = req.supabase || getAdminClient();
    const meta = await getProfilesMeta(reader);
    const { data: rawTarget, error: targetErr } = await reader
      .from(meta.tableName)
      .select('*')
      .eq('id', targetId)
      .maybeSingle();

    const target = normalizeProfileRow(rawTarget);
    if (targetErr || !target) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    if (await isTableMissingFromSchema('followers')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const storeTarget = getStoreProfile(targetId) || target;
      const nowIso = new Date().toISOString();
      if (storeTarget.is_private) {
        let reqRow = store.follow_requests.find((r) => r.requester_id === req.user.id && r.target_id === targetId);
        if (!reqRow) {
          reqRow = {
            id: globalThis.crypto.randomUUID(),
            requester_id: req.user.id,
            target_id: targetId,
            status: 'pending',
            created_at: nowIso,
          };
          store.follow_requests.unshift(reqRow);
        } else {
          reqRow.status = 'pending';
        }
        store.notifications.unshift({
          id: globalThis.crypto.randomUUID(),
          recipient_id: targetId,
          actor_id: req.user.id,
          type: 'follow_request',
          entity_type: 'follow_request',
          entity_id: reqRow.id,
          message: 'sent you a follow request',
          is_read: false,
          created_at: nowIso,
        });
        persistDemoStore();
        emitToUsers([targetId], { type: 'notification-event' });
        return res.json({ status: 'requested', request: reqRow });
      }

      if (!store.followers.some((f) => f.follower_id === req.user.id && f.following_id === targetId)) {
        store.followers.push({
          id: globalThis.crypto.randomUUID(),
          follower_id: req.user.id,
          following_id: targetId,
          created_at: nowIso,
        });
        store.notifications.unshift({
          id: globalThis.crypto.randomUUID(),
          recipient_id: targetId,
          actor_id: req.user.id,
          type: 'follow',
          entity_type: 'profile',
          entity_id: req.user.id,
          message: 'started following you',
          is_read: false,
          created_at: nowIso,
        });
        persistDemoStore();
        emitToUsers([targetId], { type: 'notification-event' });
      }
      return res.json({ status: 'following' });
    }

    if (target.is_private) {
      const { data: existing } = await req.supabase
        .from('follow_requests')
        .select('*')
        .eq('requester_id', req.user.id)
        .eq('target_id', targetId)
        .maybeSingle();

      if (existing?.status === 'pending') {
        return res.json({ status: 'requested', request: existing });
      }

      const { data: request, error } = await req.supabase
        .from('follow_requests')
        .upsert({ requester_id: req.user.id, target_id: targetId, status: 'pending' }, { onConflict: 'requester_id,target_id' })
        .select('*')
        .single();

      if (error) return handleSupabaseRouteError(res, error, 'close_friends');

      await createNotification(req.supabase, {
        recipient_id: targetId,
        actor_id: req.user.id,
        type: 'follow_request',
        entity_type: 'follow_request',
        entity_id: request.id,
        message: 'sent you a follow request',
      });

      return res.json({ status: 'requested', request });
    }

    const { error } = await req.supabase.from('followers').insert({
      follower_id: req.user.id,
      following_id: targetId,
    });

    if (error && !error.message.includes('duplicate')) {
      return handleSupabaseRouteError(res, error, 'blocked_users');
    }

    await createNotification(req.supabase, {
      recipient_id: targetId,
      actor_id: req.user.id,
      type: 'follow',
      entity_type: 'profile',
      entity_id: req.user.id,
      message: 'started following you',
    });

    res.json({ status: 'following' });
  })
);

router.delete(
  '/:id/follow',
  requireAuth,
  asyncHandler(async (req, res) => {
    const targetId = req.params.id;
    if (await isTableMissingFromSchema('followers')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      store.followers = store.followers.filter((f) => !(f.follower_id === req.user.id && f.following_id === targetId));
      store.follow_requests = store.follow_requests.filter(
        (r) => !(r.requester_id === req.user.id && r.target_id === targetId)
      );
      persistDemoStore();
      return res.json({ status: 'unfollowed' });
    }

    const [unfollowRes, reqDelRes] = await Promise.all([
      req.supabase.from('followers').delete().eq('follower_id', req.user.id).eq('following_id', targetId),
      req.supabase.from('follow_requests').delete().eq('requester_id', req.user.id).eq('target_id', targetId),
    ]);
    if (unfollowRes.error) return handleSupabaseRouteError(res, unfollowRes.error, 'followers');
    if (reqDelRes.error) return handleSupabaseRouteError(res, reqDelRes.error, 'follow_requests');
    res.json({ status: 'unfollowed' });
  })
);

router.post(
  '/follow-requests/:requestId/respond',
  requireAuth,
  validateBody(z.object({ action: z.enum(['accept', 'reject']) })),
  asyncHandler(async (req, res) => {
    const { requestId } = req.params;
    const { action } = req.validatedBody;

    if (await isTableMissingFromSchema('follow_requests')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const reqRow = store.follow_requests.find((r) => r.id === requestId && r.target_id === req.user.id);
      if (!reqRow) return res.status(404).json({ error: 'Follow request not found' });

      if (action === 'reject') {
        reqRow.status = 'rejected';
        store.notifications = store.notifications.filter(
          (n) => !(n.recipient_id === req.user.id && n.type === 'follow_request' && (n.entity_id === requestId || n.actor_id === reqRow.requester_id))
        );
        persistDemoStore();
        return res.json({ status: 'rejected' });
      }

      reqRow.status = 'accepted';
      if (!store.followers.some((f) => f.follower_id === reqRow.requester_id && f.following_id === req.user.id)) {
        store.followers.push({
          id: globalThis.crypto.randomUUID(),
          follower_id: reqRow.requester_id,
          following_id: req.user.id,
          created_at: new Date().toISOString(),
        });
      }
      store.notifications = store.notifications.filter(
        (n) => !(n.recipient_id === req.user.id && n.type === 'follow_request' && (n.entity_id === requestId || n.actor_id === reqRow.requester_id))
      );
      store.notifications.unshift({
        id: globalThis.crypto.randomUUID(),
        recipient_id: reqRow.requester_id,
        actor_id: req.user.id,
        type: 'follow_accept',
        entity_type: 'profile',
        entity_id: req.user.id,
        message: 'accepted your follow request',
        is_read: false,
        created_at: new Date().toISOString(),
      });
      persistDemoStore();
      emitToUsers([reqRow.requester_id], { type: 'notification-event' });
      return res.json({ status: 'accepted' });
    }

    const { data: request, error } = await req.supabase
      .from('follow_requests')
      .select('*')
      .eq('id', requestId)
      .eq('target_id', req.user.id)
      .maybeSingle();

    if (error) return handleSupabaseRouteError(res, error, 'follow_requests');
    if (!request) {
      return res.status(404).json({ error: 'Follow request not found' });
    }

    if (action === 'reject') {
      const { error: rejectErr } = await req.supabase
        .from('follow_requests')
        .update({ status: 'rejected' })
        .eq('id', requestId);
      if (rejectErr) return handleSupabaseRouteError(res, rejectErr, 'follow_requests');
      return res.json({ status: 'rejected' });
    }

    const { error: acceptErr } = await req.supabase
      .from('follow_requests')
      .update({ status: 'accepted' })
      .eq('id', requestId);
    if (acceptErr) return handleSupabaseRouteError(res, acceptErr, 'follow_requests');

    // Try authenticated user first (allowed once request.status='accepted'), fall back to service role
    let followErr = null;
    for (const writer of [req.supabase, getAdminClient()].filter(Boolean)) {
      const resFollow = await writer
        .from('followers')
        .upsert({ follower_id: request.requester_id, following_id: req.user.id }, { onConflict: 'follower_id,following_id' });
      followErr = resFollow.error;
      if (!followErr) break;
    }
    if (followErr) return handleSupabaseRouteError(res, followErr, 'followers');

    await createNotification(req.supabase, {
      recipient_id: request.requester_id,
      actor_id: req.user.id,
      type: 'follow_accept',
      entity_type: 'profile',
      entity_id: req.user.id,
      message: 'accepted your follow request',
    });

    res.json({ status: 'accepted' });
  })
);

router.post(
  '/:id/block',
  requireAuth,
  asyncHandler(async (req, res) => {
    const blockedId = req.params.id;
    const { error } = await req.supabase.from('blocked_users').insert({
      blocker_id: req.user.id,
      blocked_id: blockedId,
    });
    if (error && !error.message.includes('duplicate')) {
      return handleSupabaseRouteError(res, error, 'blocked_users');
    }
    // Remove mutual follow relationships
    await Promise.all([
      req.supabase.from('followers').delete().eq('follower_id', req.user.id).eq('following_id', blockedId),
      req.supabase.from('followers').delete().eq('follower_id', blockedId).eq('following_id', req.user.id),
    ]);
    res.json({ blocked: true });
  })
);

router.delete(
  '/:id/block',
  requireAuth,
  asyncHandler(async (req, res) => {
    await req.supabase.from('blocked_users').delete().eq('blocker_id', req.user.id).eq('blocked_id', req.params.id);
    res.json({ blocked: false });
  })
);

router.post(
  '/:id/close-friend',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { error } = await req.supabase
      .from('close_friends')
      .upsert({ user_id: req.user.id, friend_id: req.params.id }, { onConflict: 'user_id,friend_id' });
    if (error) return handleSupabaseRouteError(res, error, 'close_friends');
    res.json({ closeFriend: true });
  })
);

router.delete(
  '/:id/close-friend',
  requireAuth,
  asyncHandler(async (req, res) => {
    await req.supabase.from('close_friends').delete().eq('user_id', req.user.id).eq('friend_id', req.params.id);
    res.json({ closeFriend: false });
  })
);

export default router;
