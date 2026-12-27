import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';

const router = Router();

// Every admin route requires BOTH valid authentication AND verified admin_roles membership
router.use(requireAuth, requireAdmin);

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const db = req.adminSupabase;
    const activeSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [usersRes, activeUsersRes, postsRes, reelsRes, reportsRes, callsRes] = await Promise.all([
      db.from('profiles').select('*', { count: 'exact', head: true }),
      db.from('profiles').select('*', { count: 'exact', head: true }).gte('last_seen_at', activeSince),
      db.from('posts').select('*', { count: 'exact', head: true }),
      db.from('reels').select('*', { count: 'exact', head: true }),
      db.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      db.from('calls').select('*', { count: 'exact', head: true }),
    ]);

    res.json({
      stats: {
        totalUsers: usersRes.count || 0,
        activeUsers24h: activeUsersRes.count || 0,
        totalPosts: postsRes.count || 0,
        totalReels: reelsRes.count || 0,
        pendingReports: reportsRes.count || 0,
        totalCalls: callsRes.count || 0,
      },
      adminRole: req.adminRole,
    });
  })
);

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = (req.query.q || '').toString().trim();
    let query = req.adminSupabase
      .from('profiles')
      .select('id, username, full_name, avatar_url, is_verified, is_suspended, is_private, is_online, last_seen_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (q) {
      query = query.or(`username.ilike.%${q}%,full_name.ilike.%${q}%`);
    }

    const { data, error } = await query;
    if (error) return res.status(400).json({ error: error.message });
    res.json({ users: data || [] });
  })
);

router.patch(
  '/users/:id/suspend',
  validateBody(z.object({ is_suspended: z.boolean() })),
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: 'Administrators cannot suspend themselves' });
    }
    const { data, error } = await req.adminSupabase
      .from('profiles')
      .update({ is_suspended: req.validatedBody.is_suspended })
      .eq('id', req.params.id)
      .select('id, username, is_suspended')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    res.json({ user: data });
  })
);

router.patch(
  '/users/:id/verify',
  validateBody(z.object({ is_verified: z.boolean() })),
  asyncHandler(async (req, res) => {
    const { data, error } = await req.adminSupabase
      .from('profiles')
      .update({ is_verified: req.validatedBody.is_verified })
      .eq('id', req.params.id)
      .select('id, username, is_verified')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    res.json({ user: data });
  })
);

router.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const status = req.query.status?.toString();
    let query = req.adminSupabase
      .from('reports')
      .select('*, reporter:profiles!reports_reporter_id_fkey(id, username, avatar_url)')
      .order('created_at', { ascending: false })
      .limit(60);

    if (status && ['pending', 'reviewed', 'resolved', 'dismissed'].includes(status)) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) return res.status(400).json({ error: error.message });
    res.json({ reports: data || [] });
  })
);

router.patch(
  '/reports/:id',
  validateBody(
    z.object({
      status: z.enum(['pending', 'reviewed', 'resolved', 'dismissed']),
      resolution_note: z.string().max(500).optional().default(''),
    })
  ),
  asyncHandler(async (req, res) => {
    const { data, error } = await req.adminSupabase
      .from('reports')
      .update({
        status: req.validatedBody.status,
        resolution_note: req.validatedBody.resolution_note,
        reviewed_by: req.user.id,
      })
      .eq('id', req.params.id)
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    res.json({ report: data });
  })
);

router.get(
  '/content',
  asyncHandler(async (req, res) => {
    const [postsRes, reelsRes] = await Promise.all([
      req.adminSupabase
        .from('posts')
        .select('id, caption, media_urls, likes_count, comments_count, created_at, author:profiles!posts_user_id_fkey(id, username)')
        .order('created_at', { ascending: false })
        .limit(30),
      req.adminSupabase
        .from('reels')
        .select('id, caption, video_url, likes_count, views_count, created_at, author:profiles!reels_user_id_fkey(id, username)')
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    res.json({
      posts: postsRes.data || [],
      reels: reelsRes.data || [],
    });
  })
);

router.delete(
  '/posts/:id',
  asyncHandler(async (req, res) => {
    const { error } = await req.adminSupabase.from('posts').delete().eq('id', req.params.id);
    if (error) return res.status(400).json({ error: error.message });
    res.json({ deleted: true });
  })
);

router.delete(
  '/reels/:id',
  asyncHandler(async (req, res) => {
    const { error } = await req.adminSupabase.from('reels').delete().eq('id', req.params.id);
    if (error) return res.status(400).json({ error: error.message });
    res.json({ deleted: true });
  })
);

export default router;
