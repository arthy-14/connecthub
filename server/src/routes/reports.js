import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { reportLimiter } from '../middleware/rateLimit.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, persistDemoStore } from '../seed/demoFallbackStore.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

const reportSchema = z.object({
  target_type: z.enum(['post', 'reel', 'user', 'comment', 'message', 'story']),
  target_id: z.string().uuid(),
  reason: z.string().trim().min(3).max(120),
  details: z.string().max(1000).optional().default(''),
});

router.post(
  '/',
  requireAuth,
  reportLimiter,
  validateBody(reportSchema),
  asyncHandler(async (req, res) => {
    const { target_type, target_id, reason, details } = req.validatedBody;

    if (await isTableMissingFromSchema('reports')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const dup = store.reports.find(
        (r) =>
          r.reporter_id === req.user.id &&
          r.target_type === target_type &&
          r.target_id === target_id &&
          r.status === 'pending'
      );
      if (dup) {
        return res.status(409).json({ error: 'You already have an open report for this item.' });
      }
      const report = {
        id: globalThis.crypto.randomUUID(),
        reporter_id: req.user.id,
        target_type,
        target_id,
        reason,
        details,
        status: 'pending',
        created_at: new Date().toISOString(),
      };
      store.reports.unshift(report);
      persistDemoStore();
      return res.status(201).json({ report });
    }

    // Duplicate/spam guard: prevent reporting the exact same item repeatedly
    const { data: existing, error: lookupError } = await req.supabase
      .from('reports')
      .select('id')
      .eq('reporter_id', req.user.id)
      .eq('target_type', target_type)
      .eq('target_id', target_id)
      .eq('status', 'pending')
      .maybeSingle();

    if (lookupError) return handleSupabaseRouteError(res, lookupError, 'reports');
    if (existing) {
      return res.status(409).json({ error: 'You already have an open report for this item.' });
    }

    const { data, error } = await req.supabase
      .from('reports')
      .insert({
        reporter_id: req.user.id,
        target_type,
        target_id,
        reason,
        details,
        status: 'pending',
      })
      .select('*')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'reports');
    res.status(201).json({ report: data });
  })
);

export default router;
