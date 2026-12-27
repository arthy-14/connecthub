import { Router } from 'express';
import { env, isSupabaseAdminConfigured, isSupabaseConfigured } from '../config/env.js';
import { createUserClient, getAdminClient } from '../config/supabase.js';
import { asyncHandler } from '../middleware/validate.js';
import { getProfilesMeta } from '../utils/profilesRepo.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const configured = isSupabaseConfigured();
    let dbConnected = false;
    let dbError = null;
    let profilesTable = null;
    let postsAccessible = false;
    let serviceRoleAccessible = false;

    if (configured) {
      try {
        const anon = createUserClient(null);
        const admin = getAdminClient();
        const meta = await getProfilesMeta(anon || admin);
        profilesTable = meta.tableName;

        for (const cli of [anon, admin].filter(Boolean)) {
          const { error } = await cli.from(meta.tableName).select('id').limit(1);
          if (!error) {
            dbConnected = true;
            dbError = null;
            break;
          }
          dbError = error.message;
        }

        if (anon) {
          const { error: postsErr } = await anon.from('posts').select('id').limit(1);
          postsAccessible = !postsErr;
        }
        if (admin) {
          const { error: adminPostsErr } = await admin.from('posts').select('id').limit(1);
          serviceRoleAccessible = !adminPostsErr;
          if (!postsAccessible && serviceRoleAccessible) postsAccessible = true;
        }
      } catch (err) {
        dbError = err.message;
      }
    }

    res.json({
      status: 'ok',
      service: 'connecthub-api',
      timestamp: new Date().toISOString(),
      supabase: {
        configured,
        adminConfigured: isSupabaseAdminConfigured(),
        connected: dbConnected,
        profilesTable,
        sqlGrantsRequired: configured && !postsAccessible,
        serviceRoleGrantsPending: configured && isSupabaseAdminConfigured() && !serviceRoleAccessible,
        error: dbError,
      },
      webrtc: {
        iceServersConfigured: env.iceServers.length > 0,
        turnConfigured: Boolean(process.env.WEBRTC_TURN_URL),
      },
    });
  })
);

export default router;
