import { Router } from 'express';
import { z } from 'zod';
import { hasCustomProvider } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { emitToUsers } from '../services/signaling.js';
import { createNotification, extractHashtags } from '../utils/helpers.js';
import { ensureLowercaseProfile, ensureUserProfile } from '../utils/profilesRepo.js';
import {
  clearTableCache,
  handleSupabaseRouteError,
  hasTable,
  isTableInSchema,
  isTableMissingFromSchema,
} from '../utils/tableResolver.js';

const router = Router();

const mediaItemSchema = z.object({
  url: z.string().trim().min(1),
  type: z.enum(['image', 'video']),
});

const createPostSchema = z.object({
  caption: z.string().max(2200).optional().default(''),
  media_urls: z.array(mediaItemSchema).min(1, 'At least one media item is required').max(10),
  location: z.string().max(120).optional().default(''),
  comments_disabled: z.boolean().optional().default(false),
});

const updatePostSchema = z.object({
  caption: z.string().max(2200).optional(),
  location: z.string().max(120).optional(),
  comments_disabled: z.boolean().optional(),
  is_archived: z.boolean().optional(),
});

router.get(
  '/feed',
  requireAuth,
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit || 20), 50);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    if (await isTableMissingFromSchema('posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const followingIds = store.followers.filter((f) => f.follower_id === req.user.id).map((f) => f.following_id);
      const feedUserIds = new Set([req.user.id, ...followingIds]);
      const savedSet = new Set(store.saved_posts.filter((s) => s.user_id === req.user.id && s.post_id).map((s) => s.post_id));

      const filtered = store.posts
        .filter((p) => !p.is_archived && (req.query.scope !== 'following' || feedUserIds.has(p.user_id)))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(offset, offset + limit)
        .map((p) => ({
          ...p,
          author: getStoreProfile(p.user_id),
          liked_by_me: store.post_likes.some((l) => l.post_id === p.id && l.user_id === req.user.id),
          saved_by_me: savedSet.has(p.id),
          comments: store.comments
            .filter((c) => c.post_id === p.id)
            .map((c) => ({
              ...c,
              author: getStoreProfile(c.user_id),
              comment_replies: store.comment_replies
                .filter((r) => r.comment_id === c.id)
                .map((r) => ({ ...r, author: getStoreProfile(r.user_id) })),
            })),
        }));
      return res.json({ posts: filtered });
    }

    const { data: followingRows } = await req.supabase
      .from('followers')
      .select('following_id')
      .eq('follower_id', req.user.id);

    const followingIds = (followingRows || []).map((r) => r.following_id);
    const feedUserIds = [...new Set([req.user.id, ...followingIds])];

    let query = req.supabase
      .from('posts')
      .select(
        `*,
        author:profiles!posts_user_id_fkey(id, username, full_name, avatar_url, is_verified),
        post_likes(user_id),
        comments(id, content, created_at, user_id, author:profiles!comments_user_id_fkey(id, username, avatar_url, is_verified), comment_replies(id, content, created_at, user_id, author:profiles!comment_replies_user_id_fkey(id, username, avatar_url)))`
      )
      .eq('is_archived', false)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (req.query.scope === 'following' && feedUserIds.length > 0) {
      query = query.in('user_id', feedUserIds);
    }

    const { data: posts, error } = await query;
    if (error) return handleSupabaseRouteError(res, error, 'posts');

    const { data: savedRows } = await req.supabase
      .from('saved_posts')
      .select('post_id')
      .eq('user_id', req.user.id)
      .not('post_id', 'is', null);

    const savedSet = new Set((savedRows || []).map((s) => s.post_id));

    const enriched = (posts || []).map((post) => ({
      ...post,
      likes_count: Math.max(post.likes_count || 0, (post.post_likes || []).length),
      comments_count: Math.max(post.comments_count || 0, (post.comments || []).length),
      liked_by_me: (post.post_likes || []).some((l) => l.user_id === req.user.id),
      saved_by_me: savedSet.has(post.id),
    }));

    res.json({ posts: enriched });
  })
);

router.get(
  '/trending',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const trending = [...store.posts]
        .filter((p) => !p.is_archived)
        .sort((a, b) => (b.likes_count || 0) + (b.comments_count || 0) - ((a.likes_count || 0) + (a.comments_count || 0)))
        .slice(0, 24)
        .map((p) => ({ ...p, author: getStoreProfile(p.user_id) }));
      return res.json({ posts: trending });
    }

    const { data, error } = await req.supabase
      .from('posts')
      .select('*, author:profiles!posts_user_id_fkey(id, username, full_name, avatar_url, is_verified), post_likes(user_id)')
      .eq('is_archived', false)
      .order('likes_count', { ascending: false })
      .order('comments_count', { ascending: false })
      .limit(24);

    if (error) return handleSupabaseRouteError(res, error, 'posts');
    const posts = (data || [])
      .map((post) => ({
        ...post,
        likes_count: Math.max(post.likes_count || 0, (post.post_likes || []).length),
      }))
      .sort((a, b) => (b.likes_count || 0) - (a.likes_count || 0));
    res.json({ posts });
  })
);

router.post(
  '/',
  requireAuth,
  validateBody(createPostSchema),
  asyncHandler(async (req, res) => {
    const { caption, media_urls, location, comments_disabled } = req.validatedBody;
    const hashtags = extractHashtags(caption);

    const postsInSchema = await isTableInSchema('posts');
    const postsAccessible = await hasTable(req.supabase, 'posts');

    // The local store is test-only. A configured Supabase project must never
    // silently persist posts outside Supabase when schema/grants are missing.
    if (hasCustomProvider() && !postsInSchema && !postsAccessible) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const post = {
        id: globalThis.crypto.randomUUID(),
        user_id: req.user.id,
        caption,
        media_urls,
        hashtags,
        location,
        likes_count: 0,
        comments_count: 0,
        shares_count: 0,
        views_count: 0,
        comments_disabled,
        is_archived: false,
        created_at: new Date().toISOString(),
      };
      store.posts.unshift(post);
      persistDemoStore();
      return res.status(201).json({
        post: { ...post, author: getStoreProfile(req.user.id, req.user), liked_by_me: false, saved_by_me: false, comments: [] },
      });
    }

    // Ensure authenticated author exists in public.profiles so posts_user_id_fkey succeeds cleanly
    const ensuredLower = await ensureLowercaseProfile(req.supabase, req.user);
    if (ensuredLower?.error?.code === '42501') {
      clearTableCache();
      return res.status(403).json({
        error:
          'Database permission denied for table public.profiles / public.posts (code 42501). Run supabase/FIX_PERMISSIONS_AND_SCHEMA.sql in Supabase Dashboard -> SQL Editor.',
      });
    }

    // Insert directly into Supabase `public.posts` using the authenticated user client (enforcing RLS)
    const { data: inserted, error } = await req.supabase
      .from('posts')
      .insert({
        user_id: req.user.id,
        caption,
        media_urls,
        hashtags,
        location,
        comments_disabled,
      })
      .select('*')
      .single();

    if (error) {
      clearTableCache();
      if (error.code === '42501') {
        return res.status(403).json({
          error:
            'Database permission denied for table public.posts (code 42501). Run supabase/FIX_PERMISSIONS_AND_SCHEMA.sql in Supabase Dashboard -> SQL Editor.',
        });
      }
      return res.status(400).json({ error: error.message });
    }

    // Attach author metadata (prefer embedded/lowercase profile, fallback to ensured profile)
    let author = ensuredLower?.profile || null;
    if (!author && !hasCustomProvider()) {
      const { profile } = await ensureUserProfile(req.supabase, req.user).catch(() => ({ profile: null }));
      author = profile;
    }

    res.status(201).json({
      post: {
        ...inserted,
        author: author
          ? {
              id: author.id,
              username: author.username,
              full_name: author.full_name,
              avatar_url: author.avatar_url,
              is_verified: Boolean(author.is_verified),
            }
          : undefined,
        liked_by_me: false,
        saved_by_me: false,
        comments: [],
      },
    });
  })
);

router.patch(
  '/:id',
  requireAuth,
  validateBody(updatePostSchema),
  asyncHandler(async (req, res) => {
    const payload = { ...req.validatedBody };
    if (payload.caption !== undefined) {
      payload.hashtags = extractHashtags(payload.caption);
    }

    if (await isTableMissingFromSchema('posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const post = store.posts.find((p) => p.id === req.params.id && p.user_id === req.user.id);
      if (!post) return res.status(404).json({ error: 'Post not found or not authorized' });
      Object.assign(post, payload);
      persistDemoStore();
      return res.json({ post });
    }

    const { data, error } = await req.supabase
      .from('posts')
      .update(payload)
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('*')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'posts');
    res.json({ post: data });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const before = store.posts.length;
      store.posts = store.posts.filter((p) => !(p.id === req.params.id && p.user_id === req.user.id));
      if (store.posts.length === before) return res.status(404).json({ error: 'Post not found or not authorized' });
      persistDemoStore();
      return res.json({ deleted: true });
    }

    const { data, error } = await req.supabase
      .from('posts')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('id');
    if (error) return handleSupabaseRouteError(res, error, 'posts');
    if (!data || data.length === 0) return res.status(404).json({ error: 'Post not found or not authorized' });
    res.json({ deleted: true });
  })
);

router.post(
  '/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    const postId = req.params.id;
    if (await isTableMissingFromSchema('post_likes')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const post = store.posts.find((p) => p.id === postId);
      if (!post) return res.status(404).json({ error: 'Post not found' });
      if (!store.post_likes.some((l) => l.post_id === postId && l.user_id === req.user.id)) {
        store.post_likes.push({ id: globalThis.crypto.randomUUID(), post_id: postId, user_id: req.user.id, created_at: new Date().toISOString() });
        post.likes_count = (post.likes_count || 0) + 1;
        if (post.user_id !== req.user.id) {
          store.notifications.unshift({
            id: globalThis.crypto.randomUUID(),
            recipient_id: post.user_id,
            actor_id: req.user.id,
            type: 'like',
            entity_type: 'post',
            entity_id: postId,
            message: 'liked your post',
            is_read: false,
            created_at: new Date().toISOString(),
          });
          emitToUsers([post.user_id], { type: 'notification-event' });
        }
        persistDemoStore();
      }
      return res.json({ liked: true });
    }

    const { error } = await req.supabase.from('post_likes').insert({ post_id: postId, user_id: req.user.id });
    if (error && !error.message.includes('duplicate')) {
      return handleSupabaseRouteError(res, error, 'post_likes');
    }

    const { data: post } = await req.supabase.from('posts').select('user_id').eq('id', postId).maybeSingle();
    if (post) {
      await createNotification(req.supabase, {
        recipient_id: post.user_id,
        actor_id: req.user.id,
        type: 'like',
        entity_type: 'post',
        entity_id: postId,
        message: 'liked your post',
      });
    }

    res.json({ liked: true });
  })
);

router.delete(
  '/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('post_likes')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const before = store.post_likes.length;
      store.post_likes = store.post_likes.filter((l) => !(l.post_id === req.params.id && l.user_id === req.user.id));
      if (store.post_likes.length < before) {
        const post = store.posts.find((p) => p.id === req.params.id);
        if (post) post.likes_count = Math.max(0, (post.likes_count || 0) - 1);
        persistDemoStore();
      }
      return res.json({ liked: false });
    }

    const { error } = await req.supabase.from('post_likes').delete().eq('post_id', req.params.id).eq('user_id', req.user.id);
    if (error) return handleSupabaseRouteError(res, error, 'post_likes');
    res.json({ liked: false });
  })
);

router.post(
  '/:id/share',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const post = store.posts.find((p) => p.id === req.params.id);
      if (!post) return res.status(404).json({ error: 'Post not found' });
      post.shares_count = (post.shares_count || 0) + 1;
      persistDemoStore();
      return res.json({ shares_count: post.shares_count });
    }

    const { data: post, error: fetchError } = await req.supabase
      .from('posts')
      .select('shares_count')
      .eq('id', req.params.id)
      .maybeSingle();
    if (fetchError) return handleSupabaseRouteError(res, fetchError, 'posts');
    if (!post) return res.status(404).json({ error: 'Post not found' });

    const { data: updated, error } = await req.supabase
      .from('posts')
      .update({ shares_count: (post.shares_count || 0) + 1 })
      .eq('id', req.params.id)
      .select('shares_count')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'posts');
    res.json({ shares_count: updated.shares_count });
  })
);

router.post(
  '/:id/comments',
  requireAuth,
  validateBody(z.object({ content: z.string().trim().min(1).max(1000) })),
  asyncHandler(async (req, res) => {
    const postId = req.params.id;
    if (await isTableMissingFromSchema('comments')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const post = store.posts.find((p) => p.id === postId);
      if (!post) return res.status(404).json({ error: 'Post not found' });
      if (post.comments_disabled) return res.status(403).json({ error: 'Comments are disabled on this post' });
      const comment = {
        id: globalThis.crypto.randomUUID(),
        post_id: postId,
        user_id: req.user.id,
        content: req.validatedBody.content,
        created_at: new Date().toISOString(),
        author: getStoreProfile(req.user.id, req.user),
      };
      store.comments.push(comment);
      post.comments_count = (post.comments_count || 0) + 1;
      if (post.user_id !== req.user.id) {
        store.notifications.unshift({
          id: globalThis.crypto.randomUUID(),
          recipient_id: post.user_id,
          actor_id: req.user.id,
          type: 'comment',
          entity_type: 'post',
          entity_id: postId,
          message: `commented: "${req.validatedBody.content.slice(0, 60)}"`,
          is_read: false,
          created_at: new Date().toISOString(),
        });
        emitToUsers([post.user_id], { type: 'notification-event' });
      }
      persistDemoStore();
      return res.status(201).json({ comment: { ...comment, comment_replies: [] } });
    }

    const { data: post, error: postErr } = await req.supabase
      .from('posts')
      .select('user_id, comments_disabled')
      .eq('id', postId)
      .maybeSingle();

    if (postErr) return handleSupabaseRouteError(res, postErr, 'posts');
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (post.comments_disabled) {
      return res.status(403).json({ error: 'Comments are disabled on this post' });
    }

    const { data: comment, error } = await req.supabase
      .from('comments')
      .insert({ post_id: postId, user_id: req.user.id, content: req.validatedBody.content })
      .select('*, author:profiles!comments_user_id_fkey(id, username, avatar_url, is_verified)')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'comments');

    await createNotification(req.supabase, {
      recipient_id: post.user_id,
      actor_id: req.user.id,
      type: 'comment',
      entity_type: 'post',
      entity_id: postId,
      message: `commented: "${req.validatedBody.content.slice(0, 60)}"`,
    });

    res.status(201).json({ comment: { ...comment, comment_replies: [] } });
  })
);

router.post(
  '/comments/:commentId/replies',
  requireAuth,
  validateBody(z.object({ content: z.string().trim().min(1).max(1000) })),
  asyncHandler(async (req, res) => {
    const { commentId } = req.params;
    if (await isTableMissingFromSchema('comment_replies')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const reply = {
        id: globalThis.crypto.randomUUID(),
        comment_id: commentId,
        user_id: req.user.id,
        content: req.validatedBody.content,
        created_at: new Date().toISOString(),
        author: getStoreProfile(req.user.id, req.user),
      };
      store.comment_replies.push(reply);
      persistDemoStore();
      return res.status(201).json({ reply });
    }

    const { data: reply, error } = await req.supabase
      .from('comment_replies')
      .insert({ comment_id: commentId, user_id: req.user.id, content: req.validatedBody.content })
      .select('*, author:profiles!comment_replies_user_id_fkey(id, username, avatar_url)')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'comment_replies');

    const { data: parentComment } = await req.supabase
      .from('comments')
      .select('user_id, post_id')
      .eq('id', commentId)
      .maybeSingle();

    if (parentComment) {
      await createNotification(req.supabase, {
        recipient_id: parentComment.user_id,
        actor_id: req.user.id,
        type: 'reply',
        entity_type: 'post',
        entity_id: parentComment.post_id,
        message: `replied: "${req.validatedBody.content.slice(0, 60)}"`,
      });
    }

    res.status(201).json({ reply });
  })
);

router.delete(
  '/comments/:commentId',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('comments')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const target = store.comments.find((c) => c.id === req.params.commentId);
      if (!target) return res.status(404).json({ error: 'Comment not found or not authorized' });
      const post = store.posts.find((p) => p.id === target.post_id);
      if (target.user_id !== req.user.id && post?.user_id !== req.user.id) {
        return res.status(404).json({ error: 'Comment not found or not authorized' });
      }
      store.comments = store.comments.filter((c) => c.id !== req.params.commentId);
      if (post) post.comments_count = Math.max(0, (post.comments_count || 0) - 1);
      persistDemoStore();
      return res.json({ deleted: true });
    }

    const { data, error } = await req.supabase
      .from('comments')
      .delete()
      .eq('id', req.params.commentId)
      .select('id');
    if (error) return handleSupabaseRouteError(res, error, 'comments');
    if (!data || data.length === 0) return res.status(404).json({ error: 'Comment not found or not authorized' });
    res.json({ deleted: true });
  })
);

router.post(
  '/:id/save',
  requireAuth,
  validateBody(z.object({ collection_id: z.string().uuid().optional().nullable() }).optional().default({})),
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('saved_posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const existing = store.saved_posts.find((s) => s.user_id === req.user.id && s.post_id === req.params.id);
      if (existing) {
        if (req.validatedBody?.collection_id !== undefined) existing.collection_id = req.validatedBody.collection_id || null;
      } else {
        store.saved_posts.unshift({
          id: globalThis.crypto.randomUUID(),
          user_id: req.user.id,
          post_id: req.params.id,
          reel_id: null,
          collection_id: req.validatedBody?.collection_id || null,
          created_at: new Date().toISOString(),
        });
      }
      persistDemoStore();
      return res.json({ saved: true });
    }

    const { data: existingSave, error: lookupError } = await req.supabase
      .from('saved_posts')
      .select('id')
      .eq('user_id', req.user.id)
      .eq('post_id', req.params.id)
      .maybeSingle();
    if (lookupError) return handleSupabaseRouteError(res, lookupError, 'saved_posts');

    let saveError = null;
    if (existingSave) {
      const { error } = await req.supabase
        .from('saved_posts')
        .update({ collection_id: req.validatedBody?.collection_id || null })
        .eq('id', existingSave.id)
        .eq('user_id', req.user.id);
      saveError = error;
    } else {
      const { error } = await req.supabase.from('saved_posts').insert({
        user_id: req.user.id,
        post_id: req.params.id,
        collection_id: req.validatedBody?.collection_id || null,
      });
      saveError = error;
    }
    if (saveError) return handleSupabaseRouteError(res, saveError, 'saved_posts');
    res.json({ saved: true });
  })
);

router.delete(
  '/:id/save',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('saved_posts')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      store.saved_posts = store.saved_posts.filter((s) => !(s.user_id === req.user.id && s.post_id === req.params.id));
      persistDemoStore();
      return res.json({ saved: false });
    }

    const { error } = await req.supabase.from('saved_posts').delete().eq('user_id', req.user.id).eq('post_id', req.params.id);
    if (error) return handleSupabaseRouteError(res, error, 'saved_posts');
    res.json({ saved: false });
  })
);

export default router;
