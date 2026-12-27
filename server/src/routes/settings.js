import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { ensureLowercaseProfile } from '../utils/profilesRepo.js';
import {
  handleSupabaseRouteError,
  isTableInSchema,
  isTableMissingFromSchema,
  resolveSavedCollectionTable,
} from '../utils/tableResolver.js';

const router = Router();

const settingsSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  notify_likes: z.boolean().optional(),
  notify_comments: z.boolean().optional(),
  notify_follows: z.boolean().optional(),
  notify_messages: z.boolean().optional(),
  notify_story_reactions: z.boolean().optional(),
  notify_calls: z.boolean().optional(),
  allow_calls_from: z.enum(['everyone', 'followers', 'nobody']).optional(),
  allow_messages_from: z.enum(['everyone', 'followers']).optional(),
  show_activity_status: z.boolean().optional(),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('user_settings')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const settings = store.user_settings.find((s) => s.user_id === req.user.id) || {
        user_id: req.user.id,
        theme: 'dark',
        notify_likes: true,
        notify_comments: true,
        notify_follows: true,
        notify_messages: true,
        notify_story_reactions: true,
        notify_calls: true,
        allow_calls_from: 'everyone',
        allow_messages_from: 'everyone',
        show_activity_status: true,
      };
      const blockedUsers = store.blocked_users
        .filter((b) => b.blocker_id === req.user.id)
        .map((b) => ({ blocked_id: b.blocked_id, created_at: b.created_at, blocked: getStoreProfile(b.blocked_id) }));
      const closeFriends = store.close_friends
        .filter((c) => c.user_id === req.user.id)
        .map((c) => ({ friend_id: c.friend_id, created_at: c.created_at, friend: getStoreProfile(c.friend_id) }));
      return res.json({ settings, blockedUsers, closeFriends });
    }

    const [{ data: settings }, { data: blocked }, { data: closeFriends }] = await Promise.all([
      req.supabase.from('user_settings').select('*').eq('user_id', req.user.id).maybeSingle(),
      req.supabase
        .from('blocked_users')
        .select('blocked_id, created_at, blocked:profiles!blocked_users_blocked_id_fkey(id, username, full_name, avatar_url)')
        .eq('blocker_id', req.user.id),
      req.supabase
        .from('close_friends')
        .select('friend_id, created_at, friend:profiles!close_friends_friend_id_fkey(id, username, full_name, avatar_url)')
        .eq('user_id', req.user.id),
    ]);

    res.json({
      settings: settings || {
        user_id: req.user.id,
        theme: 'dark',
        notify_likes: true,
        notify_comments: true,
        notify_follows: true,
        notify_messages: true,
        notify_story_reactions: true,
        notify_calls: true,
        allow_calls_from: 'everyone',
        allow_messages_from: 'everyone',
        show_activity_status: true,
      },
      blockedUsers: blocked || [],
      closeFriends: closeFriends || [],
    });
  })
);

router.patch(
  '/',
  requireAuth,
  validateBody(settingsSchema),
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('user_settings')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      let existing = store.user_settings.find((s) => s.user_id === req.user.id);
      if (!existing) {
        existing = {
          user_id: req.user.id,
          theme: 'dark',
          notify_likes: true,
          notify_comments: true,
          notify_follows: true,
          notify_messages: true,
          notify_story_reactions: true,
          notify_calls: true,
          allow_calls_from: 'everyone',
          allow_messages_from: 'everyone',
          show_activity_status: true,
        };
        store.user_settings.push(existing);
      }
      Object.assign(existing, req.validatedBody);
      persistDemoStore();
      return res.json({ settings: existing });
    }

    const profileRes = await ensureLowercaseProfile(req.supabase, req.user);
    if (profileRes?.error) return handleSupabaseRouteError(res, profileRes.error, 'profiles');

    const { data, error } = await req.supabase
      .from('user_settings')
      .upsert({ user_id: req.user.id, ...req.validatedBody }, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'user_settings');
    res.json({ settings: data });
  })
);

router.get(
  '/activity',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('saved_posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const myPosts = store.posts.filter((p) => p.user_id === req.user.id);
      const myReels = store.reels.filter((r) => r.user_id === req.user.id);
      const totalLikesReceived =
        myPosts.reduce((a, p) => a + (p.likes_count || 0), 0) + myReels.reduce((a, r) => a + (r.likes_count || 0), 0);
      const totalViews =
        myPosts.reduce((a, p) => a + (p.views_count || 0), 0) + myReels.reduce((a, r) => a + (r.views_count || 0), 0);

      const savedItems = store.saved_posts
        .filter((s) => s.user_id === req.user.id)
        .map((s) => {
          const post = s.post_id ? store.posts.find((p) => p.id === s.post_id) : null;
          const reel = s.reel_id ? store.reels.find((r) => r.id === s.reel_id) : null;
          return {
            ...s,
            post: post ? { ...post, author: getStoreProfile(post.user_id) } : null,
            reel: reel ? { ...reel, author: getStoreProfile(reel.user_id) } : null,
          };
        });

      const storyReactions = store.story_views
        .filter((v) => v.viewer_id === req.user.id && v.reaction)
        .map((v) => {
          const story = store.stories.find((s) => s.id === v.story_id) || null;
          return { ...v, story };
        });

      return res.json({
        summary: {
          postsCount: myPosts.length,
          reelsCount: myReels.length,
          totalLikesReceived,
          totalViews,
          likesGiven: store.post_likes.filter((l) => l.user_id === req.user.id).length,
          commentsGiven: store.comments.filter((c) => c.user_id === req.user.id).length,
          callsInitiated: store.calls.filter((c) => c.caller_id === req.user.id).length,
        },
        postAnalytics: myPosts,
        reelAnalytics: myReels,
        savedItems,
        storyReactions,
      });
    }

    const [postsRes, reelsRes, likesGivenRes, commentsGivenRes, savedRes, callsRes, storyReactionsRes] = await Promise.all([
      req.supabase.from('posts').select('id, caption, likes_count, comments_count, shares_count, views_count, created_at').eq('user_id', req.user.id).order('created_at', { ascending: false }),
      req.supabase.from('reels').select('id, caption, likes_count, comments_count, views_count, created_at').eq('user_id', req.user.id).order('created_at', { ascending: false }),
      req.supabase.from('post_likes').select('*', { count: 'exact', head: true }).eq('user_id', req.user.id),
      req.supabase.from('comments').select('*', { count: 'exact', head: true }).eq('user_id', req.user.id),
      req.supabase
        .from('saved_posts')
        .select(
          `id, created_at, collection_id, post_id, reel_id,
          post:posts(id, caption, media_urls, likes_count, author:profiles!posts_user_id_fkey(id, username, avatar_url)),
          reel:reels(id, caption, video_url, thumbnail_url, likes_count, author:profiles!reels_user_id_fkey(id, username, avatar_url))`
        )
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false }),
      req.supabase.from('calls').select('*', { count: 'exact', head: true }).eq('caller_id', req.user.id),
      req.supabase
        .from('story_views')
        .select('id, reaction, viewed_at, story_id, story:stories(id, caption, media_url, media_type, user_id)')
        .eq('viewer_id', req.user.id)
        .not('reaction', 'is', null)
        .order('viewed_at', { ascending: false })
        .limit(20),
    ]);

    const firstErr = [postsRes.error, reelsRes.error, likesGivenRes.error, commentsGivenRes.error, savedRes.error].find(Boolean);
    if (firstErr) {
      return handleSupabaseRouteError(res, firstErr, 'saved_posts');
    }

    const posts = postsRes.data || [];
    const reels = reelsRes.data || [];
    const totalLikesReceived =
      posts.reduce((acc, p) => acc + (p.likes_count || 0), 0) +
      reels.reduce((acc, r) => acc + (r.likes_count || 0), 0);
    const totalViews =
      posts.reduce((acc, p) => acc + (p.views_count || 0), 0) +
      reels.reduce((acc, r) => acc + (r.views_count || 0), 0);

    res.json({
      summary: {
        postsCount: posts.length,
        reelsCount: reels.length,
        totalLikesReceived,
        totalViews,
        likesGiven: likesGivenRes.count || 0,
        commentsGiven: commentsGivenRes.count || 0,
        callsInitiated: callsRes.error ? 0 : callsRes.count || 0,
      },
      postAnalytics: posts,
      reelAnalytics: reels,
      savedItems: savedRes.data || [],
      storyReactions: storyReactionsRes.data || [],
    });
  })
);

router.get(
  '/collections',
  requireAuth,
  asyncHandler(async (req, res) => {
    const hasColTable = (await isTableInSchema('saved_collections')) || (await isTableInSchema('saved_collection'));
    if (!hasColTable) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const collections = store.saved_collections
        .filter((c) => c.user_id === req.user.id)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      return res.json({ collections });
    }

    const table = await resolveSavedCollectionTable(req.supabase);
    const { data, error } = await req.supabase
      .from(table)
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) return handleSupabaseRouteError(res, error, table);
    res.json({ collections: data || [] });
  })
);

router.post(
  '/collections',
  requireAuth,
  validateBody(z.object({ name: z.string().trim().min(1).max(60), is_private: z.boolean().optional().default(true) })),
  asyncHandler(async (req, res) => {
    const hasColTable = (await isTableInSchema('saved_collections')) || (await isTableInSchema('saved_collection'));
    if (!hasColTable) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const duplicate = store.saved_collections.find(
        (c) => c.user_id === req.user.id && c.name.toLowerCase() === req.validatedBody.name.toLowerCase()
      );
      if (duplicate) return res.status(400).json({ error: 'Collection already exists' });
      const col = {
        id: globalThis.crypto.randomUUID(),
        user_id: req.user.id,
        name: req.validatedBody.name,
        cover_url: '',
        is_private: req.validatedBody.is_private,
        created_at: new Date().toISOString(),
      };
      store.saved_collections.unshift(col);
      persistDemoStore();
      return res.status(201).json({ collection: col });
    }

    const table = await resolveSavedCollectionTable(req.supabase);
    const { data, error } = await req.supabase
      .from(table)
      .insert({ user_id: req.user.id, ...req.validatedBody })
      .select('*')
      .single();

    if (error) return handleSupabaseRouteError(res, error, table);
    res.status(201).json({ collection: data });
  })
);

router.delete(
  '/collections/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const hasColTable = (await isTableInSchema('saved_collections')) || (await isTableInSchema('saved_collection'));
    if (!hasColTable) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      store.saved_collections = store.saved_collections.filter(
        (c) => !(c.id === req.params.id && c.user_id === req.user.id)
      );
      for (const s of store.saved_posts) {
        if (s.collection_id === req.params.id && s.user_id === req.user.id) s.collection_id = null;
      }
      persistDemoStore();
      return res.json({ deleted: true });
    }

    const table = await resolveSavedCollectionTable(req.supabase);
    const { error } = await req.supabase
      .from(table)
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id);
    if (error) return handleSupabaseRouteError(res, error, table);
    res.json({ deleted: true });
  })
);

router.patch(
  '/saved/:id',
  requireAuth,
  validateBody(z.object({ collection_id: z.string().uuid().nullable() })),
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('saved_posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const item = store.saved_posts.find((s) => s.id === req.params.id && s.user_id === req.user.id);
      if (!item) return res.status(404).json({ error: 'Saved item not found' });
      item.collection_id = req.validatedBody.collection_id;
      persistDemoStore();
      return res.json({ savedItem: item });
    }

    const { data, error } = await req.supabase
      .from('saved_posts')
      .update({ collection_id: req.validatedBody.collection_id })
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('*')
      .single();

    if (error) return handleSupabaseRouteError(res, error, table);
    res.json({ savedItem: data });
  })
);

export default router;
