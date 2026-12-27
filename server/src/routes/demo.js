import { Router } from 'express';
import { getAdminClient } from '../config/supabase.js';
import { strictActionLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../middleware/validate.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seedConnectHubDemoData } from '../seed/demoSeeder.js';
import { getProfilesMeta, normalizeProfileRow } from '../utils/profilesRepo.js';

const router = Router();

/**
 * Public list of sample accounts for Quick Sign In (never returns real private user data or secret keys).
 */
router.get(
  '/accounts',
  asyncHandler(async (_req, res) => {
    const admin = getAdminClient();
    const usernames = DEMO_ACCOUNTS.map((a) => a.username);
    let profilesByUsername = new Map();

    if (admin) {
      const meta = await getProfilesMeta(admin);
      const { data } = await admin.from(meta.tableName).select('*').in('username', usernames);
      for (const row of data || []) {
        const norm = normalizeProfileRow(row);
        profilesByUsername.set(norm.username, norm);
      }
    }

    res.json({
      demoPassword: DEMO_PASSWORD,
      accounts: DEMO_ACCOUNTS.map((acc) => {
        const existing = profilesByUsername.get(acc.username);
        return {
          username: acc.username,
          full_name: acc.full_name,
          email: acc.email,
          avatar_url: existing?.avatar_url || `/demo-media/avatars/${acc.avatarFile}`,
          seeded: Boolean(existing),
        };
      }),
    });
  })
);

router.post(
  '/seed',
  strictActionLimiter,
  asyncHandler(async (_req, res) => {
    const summary = await seedConnectHubDemoData();
    res.json({ ok: true, summary });
  })
);

export default router;
