import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { emitToUsers } from '../services/signaling.js';
import { createNotification } from '../utils/helpers.js';
import { ensureLowercaseProfile } from '../utils/profilesRepo.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

const createStorySchema = z.object({
  media_url: z.string().trim().min(1),
  media_type: z.enum(['image', 'video']),
  caption: z.string().max(300).optional().default(''),
  close_friends_only: z.boolean().optional().default(false),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const nowIso = new Date().toISOString();
    if (await isTableMissingFromSchema('stories')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const active = store.stories
        .filter((s) => s.expires_at > nowIso)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

      const groupedMap = new Map();
      for (const story of active) {
        const uid = story.user_id;
        const author = getStoreProfile(uid);
        if (!author) continue;
        if (!groupedMap.has(uid)) {
          groupedMap.set(uid, { user: author, hasUnviewed: false, hasCloseFriends: false, stories: [] });
        }
        const views = store.story_views.filter((v) => v.story_id === story.id);
        const viewedByMe = views.some((v) => v.viewer_id === req.user.id);
        const group = groupedMap.get(uid);
        if (!viewedByMe) group.hasUnviewed = true;
        if (story.close_friends_only) group.hasCloseFriends = true;
        group.stories.push({ ...story, author, story_views: views, viewed_by_me: viewedByMe });
      }
      return res.json({ storyGroups: Array.from(groupedMap.values()) });
    }

    const { data, error } = await req.supabase
      .from('stories')
      .select(
        `*,
        author:profiles!stories_user_id_fkey(id, username, full_name, avatar_url, is_verified),
        story_views(viewer_id, reaction)`
      )
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: true });

    if (error) return handleSupabaseRouteError(res, error, 'stories');

    // Group stories by author
    const groupedMap = new Map();
    for (const story of data || []) {
      const uid = story.user_id;
      if (!groupedMap.has(uid)) {
        groupedMap.set(uid, {
          user: story.author,
          hasUnviewed: false,
          hasCloseFriends: false,
          stories: [],
        });
      }
      const viewedByMe = (story.story_views || []).some((v) => v.viewer_id === req.user.id);
      const group = groupedMap.get(uid);
      if (!viewedByMe) group.hasUnviewed = true;
      if (story.close_friends_only) group.hasCloseFriends = true;
      group.stories.push({ ...story, viewed_by_me: viewedByMe });
    }

    res.json({ storyGroups: Array.from(groupedMap.values()) });
  })
);

router.post(
  '/',
  requireAuth,
  validateBody(createStorySchema),
  asyncHandler(async (req, res) => {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    if (await isTableMissingFromSchema('stories')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const story = {
        id: globalThis.crypto.randomUUID(),
        user_id: req.user.id,
        ...req.validatedBody,
        views_count: 0,
        expires_at: expiresAt,
        created_at: new Date().toISOString(),
      };
      store.stories.push(story);
      persistDemoStore();
      return res.status(201).json({ story: { ...story, author: getStoreProfile(req.user.id, req.user) } });
    }

    const profileRes = await ensureLowercaseProfile(req.supabase, req.user);
    if (profileRes?.error) {
      return handleSupabaseRouteError(res, profileRes.error, 'profiles');
    }

    const { data, error } = await req.supabase
      .from('stories')
      .insert({
        user_id: req.user.id,
        ...req.validatedBody,
        expires_at: expiresAt,
      })
      .select('*, author:profiles!stories_user_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'stories');
    res.status(201).json({ story: data });
  })
);

router.post(
  '/:id/view',
  requireAuth,
  validateBody(z.object({ reaction: z.string().max(16).optional().nullable() }).optional().default({})),
  asyncHandler(async (req, res) => {
    const storyId = req.params.id;
    const reaction = req.validatedBody?.reaction || null;

    if (await isTableMissingFromSchema('story_views')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const existing = store.story_views.find((v) => v.story_id === storyId && v.viewer_id === req.user.id);
      if (existing) {
        if (reaction !== null) existing.reaction = reaction;
        existing.viewed_at = new Date().toISOString();
      } else {
        store.story_views.push({
          id: globalThis.crypto.randomUUID(),
          story_id: storyId,
          viewer_id: req.user.id,
          reaction,
          viewed_at: new Date().toISOString(),
        });
        const st = store.stories.find((s) => s.id === storyId);
        if (st) st.views_count = (st.views_count || 0) + 1;
      }
      if (reaction) {
        const st = store.stories.find((s) => s.id === storyId);
        if (st && st.user_id !== req.user.id) {
          store.notifications.unshift({
            id: globalThis.crypto.randomUUID(),
            recipient_id: st.user_id,
            actor_id: req.user.id,
            type: 'story_reaction',
            entity_type: 'story',
            entity_id: storyId,
            message: `reacted ${reaction} to your story`,
            is_read: false,
            created_at: new Date().toISOString(),
          });
          emitToUsers([st.user_id], { type: 'notification-event' });
        }
      }
      persistDemoStore();
      return res.json({ recorded: true, reaction });
    }

    const { error } = await req.supabase.from('story_views').upsert(
      {
        story_id: storyId,
        viewer_id: req.user.id,
        reaction,
      },
      { onConflict: 'story_id,viewer_id' }
    );

    if (error) return handleSupabaseRouteError(res, error, 'stories');

    if (reaction) {
      const { data: story } = await req.supabase.from('stories').select('user_id').eq('id', storyId).maybeSingle();
      if (story) {
        await createNotification(req.supabase, {
          recipient_id: story.user_id,
          actor_id: req.user.id,
          type: 'story_reaction',
          entity_type: 'story',
          entity_id: storyId,
          message: `reacted ${reaction} to your story`,
        });
      }
    }

    res.json({ recorded: true, reaction });
  })
);

router.get(
  '/:id/viewers',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('story_views')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const viewers = store.story_views
        .filter((v) => v.story_id === req.params.id)
        .map((v) => ({ ...v, viewer: getStoreProfile(v.viewer_id) }));
      return res.json({ viewers });
    }

    const { data, error } = await req.supabase
      .from('story_views')
      .select('viewed_at, reaction, viewer:profiles!story_views_viewer_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .eq('story_id', req.params.id)
      .order('viewed_at', { ascending: false });

    if (error) return handleSupabaseRouteError(res, error, 'stories');
    res.json({ viewers: data || [] });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('stories')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const before = store.stories.length;
      store.stories = store.stories.filter((s) => !(s.id === req.params.id && s.user_id === req.user.id));
      if (store.stories.length === before) return res.status(404).json({ error: 'Story not found or not authorized' });
      persistDemoStore();
      return res.json({ deleted: true });
    }

    const { data, error } = await req.supabase
      .from('stories')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('id');
    if (error) return handleSupabaseRouteError(res, error, 'stories');
    if (!data || data.length === 0) return res.status(404).json({ error: 'Story not found or not authorized' });
    res.json({ deleted: true });
  })
);

export default router;
