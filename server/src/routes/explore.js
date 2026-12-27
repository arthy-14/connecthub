import { Router } from 'express';
import { getAdminClient } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile } from '../seed/demoFallbackStore.js';
import { getProfilesMeta, normalizeProfileRow } from '../utils/profilesRepo.js';
import { handleSupabaseRouteError, isTableInSchema } from '../utils/tableResolver.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = (req.query.q || '').toString().trim();
    const tag = (req.query.tag || '').toString().trim().replace(/^#/, '').toLowerCase();

    const reader = req.supabase || getAdminClient();
    const meta = await getProfilesMeta(reader);

    const { data: rawMyProfile } = await reader
      .from(meta.tableName)
      .select('*')
      .eq('id', req.user.id)
      .maybeSingle();

    const myProfile = normalizeProfileRow(rawMyProfile);
    const myInterests = (myProfile?.interests || []).map((i) => i.toLowerCase());

    let usersQuery = reader
      .from(meta.tableName)
      .select('*')
      .neq('id', req.user.id)
      .limit(25);

    if (q) {
      usersQuery = usersQuery.or(`username.ilike.%${q}%,full_name.ilike.%${q}%`);
    }

    let postsQuery = req.supabase
      .from('posts')
      .select('*, author:profiles!posts_user_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .eq('is_archived', false)
      .order('likes_count', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(30);

    if (tag) {
      postsQuery = postsQuery.contains('hashtags', [tag]);
    } else if (q) {
      postsQuery = postsQuery.ilike('caption', `%${q}%`);
    }

    let reelsQuery = req.supabase
      .from('reels')
      .select('*, author:profiles!reels_user_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .order('views_count', { ascending: false })
      .order('likes_count', { ascending: false })
      .limit(12);

    if (tag) {
      reelsQuery = reelsQuery.contains('hashtags', [tag]);
    }

    const [hasPosts, hasReels] = await Promise.all([
      isTableInSchema('posts'),
      isTableInSchema('reels'),
    ]);

    if (!hasPosts && !hasReels) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const usersRes = await usersQuery;
      const users = (usersRes.data || [])
        .map((row) => normalizeProfileRow(row))
        .filter((u) => u && !u.is_suspended);

      const qLower = q.toLowerCase();
      const filteredPosts = store.posts
        .filter((p) => !p.is_archived)
        .filter((p) => (!tag || (p.hashtags || []).includes(tag)) && (!qLower || p.caption.toLowerCase().includes(qLower)))
        .map((p) => ({ ...p, author: getStoreProfile(p.user_id) }));

      const filteredReels = store.reels
        .filter((r) => !tag || (r.hashtags || []).includes(tag))
        .map((r) => ({ ...r, author: getStoreProfile(r.user_id) }));

      const tagCounts = new Map();
      for (const item of [...store.posts, ...store.reels]) {
        for (const h of item.hashtags || []) {
          tagCounts.set(h, (tagCounts.get(h) || 0) + 1 + (item.likes_count || 0));
        }
      }
      const trendingHashtags = Array.from(tagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([name, score]) => ({ tag: name, score }));

      return res.json({
        users: users.length > 0 ? users : Object.values(store.profilesById).filter((u) => u.id !== req.user.id),
        posts: filteredPosts,
        reels: filteredReels,
        trendingHashtags,
      });
    }

    const [usersRes, postsRes, reelsRes] = await Promise.all([usersQuery, postsQuery, reelsQuery]);
    if (postsRes.error) return handleSupabaseRouteError(res, postsRes.error, 'posts');
    if (reelsRes.error) return handleSupabaseRouteError(res, reelsRes.error, 'reels');

    const users = (usersRes.data || [])
      .map((row) => normalizeProfileRow(row))
      .filter((u) => u && !u.is_suspended);

    // Extract trending hashtags across posts
    const tagCounts = new Map();
    for (const post of postsRes.data || []) {
      for (const h of post.hashtags || []) {
        tagCounts.set(h, (tagCounts.get(h) || 0) + 1 + (post.likes_count || 0));
      }
    }
    const trendingHashtags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, score]) => ({ tag: name, score }));

    // Interest-based prioritization
    const recommendedPosts = [...(postsRes.data || [])].sort((a, b) => {
      const aMatch = (a.hashtags || []).some((h) => myInterests.includes(h)) ? 10 : 0;
      const bMatch = (b.hashtags || []).some((h) => myInterests.includes(h)) ? 10 : 0;
      return bMatch + (b.likes_count || 0) - (aMatch + (a.likes_count || 0));
    });

    res.json({
      users,
      posts: recommendedPosts,
      reels: reelsRes.data || [],
      trendingHashtags,
    });
  })
);

export default router;
