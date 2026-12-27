import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('notifications')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const list = store.notifications
        .filter((n) => n.recipient_id === req.user.id)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 60)
        .map((n) => ({
          ...n,
          actor: n.actor_id ? getStoreProfile(n.actor_id) : undefined,
        }));
      return res.json({ notifications: list });
    }

    const { data, error } = await req.supabase
      .from('notifications')
      .select('*, actor:profiles!notifications_actor_id_fkey(id, username, full_name, avatar_url, is_verified)')
      .eq('recipient_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(60);

    if (error) return handleSupabaseRouteError(res, error, 'notifications');
    res.json({ notifications: data || [] });
  })
);

router.patch(
  '/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('notifications')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      for (const n of store.notifications) {
        if (n.recipient_id === req.user.id) n.is_read = true;
      }
      persistDemoStore();
      return res.json({ updated: true });
    }

    const { error } = await req.supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', req.user.id)
      .eq('is_read', false);

    if (error) return handleSupabaseRouteError(res, error, 'notifications');
    res.json({ updated: true });
  })
);

router.patch(
  '/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('notifications')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const item = store.notifications.find((n) => n.id === req.params.id && n.recipient_id === req.user.id);
      if (item) item.is_read = true;
      persistDemoStore();
      return res.json({ updated: true });
    }

    const { error } = await req.supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .eq('recipient_id', req.user.id);

    if (error) return handleSupabaseRouteError(res, error, 'notifications');
    res.json({ updated: true });
  })
);

export default router;
