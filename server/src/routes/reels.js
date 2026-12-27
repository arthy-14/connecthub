import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { emitToUsers } from '../services/signaling.js';
import { createNotification, extractHashtags } from '../utils/helpers.js';
import { ensureLowercaseProfile } from '../utils/profilesRepo.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

const createReelSchema = z.object({
  video_url: z.string().trim().min(1),
  thumbnail_url: z.string().optional().or(z.literal('')),
  caption: z.string().max(1000).optional().default(''),
  audio_title: z.string().max(100).optional().default('Original Audio'),
  duration_seconds: z.number().int().min(0).max(300).optional().default(0),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit || 15), 40);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    if (await isTableMissingFromSchema('reels')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const savedSet = new Set(
        store.saved_posts.filter((s) => s.user_id === req.user.id && s.reel_id).map((s) => s.reel_id)
      );
      const list = [...store.reels]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(offset, offset + limit)
        .map((r) => ({
          ...r,
          author: getStoreProfile(r.user_id),
          liked_by_me: store.reel_likes.some((l) => l.reel_id === r.id && l.user_id === req.user.id),
          saved_by_me: savedSet.has(r.id),
          reel_comments: store.reel_comments
            .filter((c) => c.reel_id === r.id)
            .map((c) => ({ ...c, author: getStoreProfile(c.user_id) })),
        }));
      return res.json({ reels: list });
    }

    const { data, error } = await req.supabase
      .from('reels')
      .select(
        `*,
        author:profiles!reels_user_id_fkey(id, username, full_name, avatar_url, is_verified),
        reel_likes(user_id),
        reel_comments(id, content, created_at, user_id, author:profiles!reel_comments_user_id_fkey(id, username, avatar_url, is_verified))`
      )
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return handleSupabaseRouteError(res, error, 'reels');

    const { data: savedRows } = await req.supabase
      .from('saved_posts')
      .select('reel_id')
      .eq('user_id', req.user.id)
      .not('reel_id', 'is', null);

    const savedSet = new Set((savedRows || []).map((r) => r.reel_id));

    const reels = (data || []).map((reel) => ({
      ...reel,
      liked_by_me: (reel.reel_likes || []).some((l) => l.user_id === req.user.id),
      saved_by_me: savedSet.has(reel.id),
    }));

    res.json({ reels });
  })
);

router.post(
  '/',
  requireAuth,
  validateBody(createReelSchema),
  asyncHandler(async (req, res) => {
    const hashtags = extractHashtags(req.validatedBody.caption);
    if (await isTableMissingFromSchema('reels')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const reel = {
        id: globalThis.crypto.randomUUID(),
        user_id: req.user.id,
        ...req.validatedBody,
        hashtags,
        views_count: 0,
        likes_count: 0,
        comments_count: 0,
        shares_count: 0,
        created_at: new Date().toISOString(),
      };
      store.reels.unshift(reel);
      persistDemoStore();
      return res.status(201).json({
        reel: { ...reel, author: getStoreProfile(req.user.id, req.user), liked_by_me: false, saved_by_me: false, reel_comments: [] },
      });
    }

    const profileRes = await ensureLowercaseProfile(req.supabase, req.user);
    if (profileRes?.error) {
      return handleSupabaseRouteError(res, profileRes.error, 'profiles');
    }

    const { data, error } = await req.supabase
      .from('reels')
      .insert({
        user_id: req.user.id,
        ...req.validatedBody,
        hashtags,
      })
      .select('*, author:profiles!reels_user_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'reels');
    res.status(201).json({ reel: { ...data, liked_by_me: false, saved_by_me: false, reel_comments: [] } });
  })
);

router.post(
  '/:id/view',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('reels')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const r = store.reels.find((x) => x.id === req.params.id);
      if (!r) return res.status(404).json({ error: 'Reel not found' });
      r.views_count = (r.views_count || 0) + 1;
      persistDemoStore();
      return res.json({ views_count: r.views_count });
    }

    const { data: reel } = await req.supabase.from('reels').select('views_count').eq('id', req.params.id).maybeSingle();
    if (!reel) return res.status(404).json({ error: 'Reel not found' });

    const { data: updated, error } = await req.supabase
      .from('reels')
      .update({ views_count: (reel.views_count || 0) + 1 })
      .eq('id', req.params.id)
      .select('views_count')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'reels');
    res.json({ views_count: updated.views_count });
  })
);

router.post(
  '/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    const reelId = req.params.id;
    if (await isTableMissingFromSchema('reel_likes')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const r = store.reels.find((x) => x.id === reelId);
      if (!r) return res.status(404).json({ error: 'Reel not found' });
      if (!store.reel_likes.some((l) => l.reel_id === reelId && l.user_id === req.user.id)) {
        store.reel_likes.push({ id: globalThis.crypto.randomUUID(), reel_id: reelId, user_id: req.user.id, created_at: new Date().toISOString() });
        r.likes_count = (r.likes_count || 0) + 1;
        if (r.user_id !== req.user.id) {
          store.notifications.unshift({
            id: globalThis.crypto.randomUUID(),
            recipient_id: r.user_id,
            actor_id: req.user.id,
            type: 'reel_like',
            entity_type: 'reel',
            entity_id: reelId,
            message: 'liked your reel',
            is_read: false,
            created_at: new Date().toISOString(),
          });
          emitToUsers([r.user_id], { type: 'notification-event' });
        }
        persistDemoStore();
      }
      return res.json({ liked: true });
    }

    const { error } = await req.supabase.from('reel_likes').insert({ reel_id: reelId, user_id: req.user.id });
    if (error && !error.message.includes('duplicate')) {
      return handleSupabaseRouteError(res, error, 'reel_likes');
    }

    const { data: reel } = await req.supabase.from('reels').select('user_id').eq('id', reelId).maybeSingle();
    if (reel) {
      await createNotification(req.supabase, {
        recipient_id: reel.user_id,
        actor_id: req.user.id,
        type: 'reel_like',
        entity_type: 'reel',
        entity_id: reelId,
        message: 'liked your reel',
      });
    }

    res.json({ liked: true });
  })
);

router.delete(
  '/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('reel_likes')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const before = store.reel_likes.length;
      store.reel_likes = store.reel_likes.filter((l) => !(l.reel_id === req.params.id && l.user_id === req.user.id));
      if (store.reel_likes.length < before) {
        const r = store.reels.find((x) => x.id === req.params.id);
        if (r) r.likes_count = Math.max(0, (r.likes_count || 0) - 1);
        persistDemoStore();
      }
      return res.json({ liked: false });
    }

    const { error } = await req.supabase.from('reel_likes').delete().eq('reel_id', req.params.id).eq('user_id', req.user.id);
    if (error) return handleSupabaseRouteError(res, error, 'reel_likes');
    res.json({ liked: false });
  })
);

router.post(
  '/:id/comments',
  requireAuth,
  validateBody(z.object({ content: z.string().trim().min(1).max(1000) })),
  asyncHandler(async (req, res) => {
    const reelId = req.params.id;
    if (await isTableMissingFromSchema('reel_comments')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const r = store.reels.find((x) => x.id === reelId);
      if (!r) return res.status(404).json({ error: 'Reel not found' });
      const comment = {
        id: globalThis.crypto.randomUUID(),
        reel_id: reelId,
        user_id: req.user.id,
        content: req.validatedBody.content,
        created_at: new Date().toISOString(),
        author: getStoreProfile(req.user.id, req.user),
      };
      store.reel_comments.push(comment);
      r.comments_count = (r.comments_count || 0) + 1;
      persistDemoStore();
      return res.status(201).json({ comment });
    }

    const { data: comment, error } = await req.supabase
      .from('reel_comments')
      .insert({ reel_id: reelId, user_id: req.user.id, content: req.validatedBody.content })
      .select('*, author:profiles!reel_comments_user_id_fkey(id, username, avatar_url, is_verified)')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'reel_comments');

    const { data: reel } = await req.supabase.from('reels').select('user_id').eq('id', reelId).maybeSingle();
    if (reel) {
      await createNotification(req.supabase, {
        recipient_id: reel.user_id,
        actor_id: req.user.id,
        type: 'reel_comment',
        entity_type: 'reel',
        entity_id: reelId,
        message: `commented on your reel: "${req.validatedBody.content.slice(0, 60)}"`,
      });
    }

    res.status(201).json({ comment });
  })
);

router.post(
  '/:id/save',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('saved_posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      if (!store.saved_posts.some((s) => s.user_id === req.user.id && s.reel_id === req.params.id)) {
        store.saved_posts.unshift({
          id: globalThis.crypto.randomUUID(),
          user_id: req.user.id,
          post_id: null,
          reel_id: req.params.id,
          collection_id: null,
          created_at: new Date().toISOString(),
        });
        persistDemoStore();
      }
      return res.json({ saved: true });
    }

    const { data: existingSave, error: lookupError } = await req.supabase
      .from('saved_posts')
      .select('id')
      .eq('user_id', req.user.id)
      .eq('reel_id', req.params.id)
      .maybeSingle();
    if (lookupError) return handleSupabaseRouteError(res, lookupError, 'saved_posts');

    if (!existingSave) {
      const { error } = await req.supabase.from('saved_posts').insert({ user_id: req.user.id, reel_id: req.params.id });
      if (error) return handleSupabaseRouteError(res, error, 'saved_posts');
    }
    res.json({ saved: true });
  })
);

router.delete(
  '/:id/save',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('saved_posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      store.saved_posts = store.saved_posts.filter((s) => !(s.user_id === req.user.id && s.reel_id === req.params.id));
      persistDemoStore();
      return res.json({ saved: false });
    }

    const { error } = await req.supabase.from('saved_posts').delete().eq('user_id', req.user.id).eq('reel_id', req.params.id);
    if (error) return handleSupabaseRouteError(res, error, 'saved_posts');
    res.json({ saved: false });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('reels')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const before = store.reels.length;
      store.reels = store.reels.filter((r) => !(r.id === req.params.id && r.user_id === req.user.id));
      if (store.reels.length === before) return res.status(404).json({ error: 'Reel not found or not authorized' });
      persistDemoStore();
      return res.json({ deleted: true });
    }

    const { data, error } = await req.supabase
      .from('reels')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('id');
    if (error) return handleSupabaseRouteError(res, error, 'reels');
    if (!data || data.length === 0) return res.status(404).json({ error: 'Reel not found or not authorized' });
    res.json({ deleted: true });
  })
);

export default router;
