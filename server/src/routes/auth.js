import { Router } from 'express';
import { z } from 'zod';
import { createUserClient, getAdminClient } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { strictActionLimiter } from '../middleware/rateLimit.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { getStoreProfile } from '../seed/demoFallbackStore.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../seed/demoSeeder.js';
import {
  ensureLowercaseProfile,
  ensureUserProfile,
  getProfilesMeta,
  normalizeProfileRow,
  pickExistingColumns,
  syncToLowercaseProfileIfExists,
} from '../utils/profilesRepo.js';

const router = Router();

const createProfileSchema = z.object({
  username: z
    .string()
    .regex(/^[a-zA-Z0-9._]{3,30}$/, 'Username must be 3-30 characters (letters, numbers, . or _)')
    .optional(),
  full_name: z.string().max(80).optional().default(''),
  avatar_url: z.string().max(500).optional().default(''),
  bio: z.string().max(500).optional().default(''),
});

const registerSchema = z.object({
  username: z.string().regex(/^[a-zA-Z0-9._]{3,30}$/, 'Username must be 3-30 characters (letters, numbers, . or _)'),
  full_name: z.string().trim().min(1, 'Full name is required').max(80),
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

const onboardingSchema = z.object({
  username: z.string().regex(/^[a-zA-Z0-9._]{3,30}$/, 'Username must be 3-30 characters (letters, numbers, . or _)'),
  full_name: z.string().min(1).max(80),
  bio: z.string().max(500).optional().default(''),
  interests: z.array(z.string().max(32)).max(12).optional().default([]),
  is_private: z.boolean().optional().default(false),
  avatar_url: z.string().max(500).optional().or(z.literal('')),
});

router.post(
  '/register',
  strictActionLimiter,
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const admin = getAdminClient();
    const anonClient = createUserClient(null);
    if (!admin || !anonClient) {
      return res.status(503).json({ error: 'Server registration requires SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_ROLE_KEY.' });
    }

    const cleanEmail = req.validatedBody.email.toLowerCase();
    const cleanUsername = req.validatedBody.username.trim().toLowerCase();
    const cleanFullName = req.validatedBody.full_name.trim();

    if (DEMO_ACCOUNTS.some((a) => a.username.toLowerCase() === cleanUsername || a.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({ error: 'That username or email is reserved for Demo Mode. Please pick your own.' });
    }

    const meta = await getProfilesMeta(anonClient);
    let usernameTaken = null;
    for (const cli of [anonClient, admin]) {
      const check = await cli.from(meta.tableName).select('id').ilike('username', cleanUsername).maybeSingle();
      if (!check.error) {
        usernameTaken = check.data;
        break;
      }
    }

    if (usernameTaken) {
      return res.status(409).json({ error: 'Username is already taken' });
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password: req.validatedBody.password,
      email_confirm: true,
      user_metadata: {
        username: cleanUsername,
        full_name: cleanFullName,
      },
    });

    if (createErr) {
      const msg = createErr.message || 'Could not create account';
      const status = msg.toLowerCase().includes('already') ? 409 : 400;
      return res.status(status).json({ error: msg });
    }

    const { data: signInData } = await anonClient.auth.signInWithPassword({
      email: cleanEmail,
      password: req.validatedBody.password,
    });
    const sessionUserClient = signInData?.session?.access_token
      ? createUserClient(signInData.session.access_token)
      : admin;

    const { profile } = await ensureUserProfile(sessionUserClient, created.user, {
      username: cleanUsername,
      full_name: cleanFullName,
    });
    await ensureLowercaseProfile(sessionUserClient, {
      ...created.user,
      user_metadata: {
        ...created.user.user_metadata,
        username: cleanUsername,
        full_name: cleanFullName,
      },
    }).catch(() => null);

    return res.status(201).json({
      user: signInData?.user || created.user,
      profile,
      session: signInData?.session || null,
    });
  })
);

router.post(
  '/login',
  strictActionLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const anonClient = createUserClient(null);
    if (!anonClient) {
      return res.status(503).json({ error: 'Supabase authentication is not configured.' });
    }

    const cleanEmail = req.validatedBody.email.toLowerCase();
    const { data, error } = await anonClient.auth.signInWithPassword({
      email: cleanEmail,
      password: req.validatedBody.password,
    });

    if (error || !data?.session?.access_token) {
      const msg = error?.message || 'Invalid login credentials';
      return res.status(401).json({
        error: msg.includes('Invalid login credentials')
          ? 'Invalid email or password. Please check your credentials or create an account.'
          : msg,
      });
    }

    const userClient = createUserClient(data.session.access_token);
    const { profile } = await ensureUserProfile(userClient, data.user).catch(() => ({ profile: null }));
    await ensureLowercaseProfile(userClient, data.user).catch(() => null);

    return res.json({
      session: data.session,
      user: data.user,
      profile,
    });
  })
);

router.post(
  '/demo-login',
  strictActionLimiter,
  validateBody(
    z.object({
      username: z.string().optional(),
      email: z.string().email().optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const admin = getAdminClient();
    const anonClient = createUserClient(null);
    if (!admin || !anonClient) {
      return res.status(503).json({ error: 'Supabase authentication is not configured.' });
    }

    const { username, email } = req.validatedBody;
    const sampleSpec = DEMO_ACCOUNTS.find(
      (a) =>
        (username && a.username.toLowerCase() === username.trim().toLowerCase()) ||
        (email && a.email.toLowerCase() === email.trim().toLowerCase())
    );
    if (!sampleSpec) {
      return res.status(400).json({ error: 'Invalid Quick Sign In account selection.' });
    }

    const { data: userList } = await admin.auth.admin.listUsers({ perPage: 200 });
    let authUser = (userList?.users || []).find(
      (u) => String(u.email || '').toLowerCase() === sampleSpec.email.toLowerCase()
    );

    if (!authUser) {
      const created = await admin.auth.admin.createUser({
        email: sampleSpec.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: { username: sampleSpec.username, full_name: sampleSpec.full_name },
      });
      if (created.error) return res.status(400).json({ error: created.error.message });
      authUser = created.data.user;
    } else {
      await admin.auth.admin.updateUserById(authUser.id, {
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: { username: sampleSpec.username, full_name: sampleSpec.full_name },
      });
    }

    const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
      email: sampleSpec.email,
      password: DEMO_PASSWORD,
    });

    if (signInErr || !signInData?.session) {
      return res.status(400).json({ error: signInErr?.message || 'Unable to sign in sample account' });
    }

    const sampleUserClient = createUserClient(signInData.session.access_token);
    await ensureUserProfile(sampleUserClient, authUser, {
      username: sampleSpec.username,
      full_name: sampleSpec.full_name,
      avatar_url: `/demo-media/avatars/${sampleSpec.avatarFile}`,
      bio: sampleSpec.bio,
    });
    await ensureLowercaseProfile(sampleUserClient, authUser).catch(() => null);

    return res.json({
      session: signInData.session,
      user: signInData.user,
    });
  })
);

router.get(
  '/check-username/:username',
  strictActionLimiter,
  asyncHandler(async (req, res) => {
    const username = (req.params.username || '').trim();
    if (!/^[a-zA-Z0-9._]{3,30}$/.test(username)) {
      return res.status(400).json({ available: false, reason: 'Invalid username format' });
    }

    const anonClient = createUserClient(null);
    const adminClient = getAdminClient();
    const clients = [anonClient, adminClient].filter(Boolean);
    if (clients.length === 0) {
      return res.status(503).json({ error: 'Supabase is not configured' });
    }

    let data = null;
    let error = null;
    for (const cli of clients) {
      const meta = await getProfilesMeta(cli);
      const resQuery = await cli
        .from(meta.tableName)
        .select('id')
        .ilike('username', username)
        .maybeSingle();
      data = resQuery.data;
      error = resQuery.error;
      if (!error) break;
    }

    if (error) {
      if (error.message?.includes('schema cache')) {
        return res.status(503).json({
          available: true,
          warning: 'Profiles table not found in schema cache.',
        });
      }
      return res.status(500).json({ error: error.message });
    }

    return res.json({ available: !data, username });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { profile } = await ensureUserProfile(req.supabase, req.user);
    const storeProfile = getStoreProfile(req.user.id);
    const mergedProfile = storeProfile
      ? {
          ...storeProfile,
          ...profile,
          website: storeProfile.website || profile.website,
          cover_url: storeProfile.cover_url || profile.cover_url,
          avatar_url: profile.avatar_url || storeProfile.avatar_url,
          bio: profile.bio || storeProfile.bio,
          is_private: Boolean(storeProfile.is_private ?? profile.is_private),
          is_verified: Boolean(storeProfile.is_verified || profile.is_verified),
        }
      : profile;

    const roleReader = req.supabase || getAdminClient();
    const { data: adminRow } = await roleReader
      .from('admin_roles')
      .select('role')
      .eq('user_id', req.user.id)
      .maybeSingle();

    res.json({
      user: req.user,
      profile: mergedProfile,
      adminRole: adminRow?.role || null,
    });
  })
);

router.post(
  '/profile',
  requireAuth,
  validateBody(createProfileSchema),
  asyncHandler(async (req, res) => {
    const { username, full_name, avatar_url, bio } = req.validatedBody;
    const { profile, created } = await ensureUserProfile(req.supabase, req.user, {
      username,
      full_name,
      avatar_url,
      bio,
    });
    await ensureLowercaseProfile(req.supabase, req.user).catch(() => null);

    res.status(created ? 201 : 200).json({ profile, created });
  })
);

router.post(
  '/onboarding',
  requireAuth,
  validateBody(onboardingSchema),
  asyncHandler(async (req, res) => {
    const { username, full_name, bio, interests, is_private, avatar_url } = req.validatedBody;

    // Ensure row exists first so update succeeds even for newly signed-up users
    const { meta } = await ensureUserProfile(req.supabase, req.user, {
      username,
      full_name,
      avatar_url,
      bio,
      onboarding_completed: true,
    });

    const reader = getAdminClient() || req.supabase;
    const { data: conflict } = await reader
      .from(meta.tableName)
      .select('id')
      .ilike('username', username)
      .neq('id', req.user.id)
      .maybeSingle();

    if (conflict) {
      return res.status(409).json({ error: 'Username is already taken' });
    }

    const updatePayload = pickExistingColumns(
      {
        username,
        full_name,
        bio,
        interests,
        is_private,
        avatar_url,
        onboarding_completed: true,
      },
      meta
    );

    const writer = getAdminClient() || req.supabase;
    let { data: updated, error } = await req.supabase
      .from(meta.tableName)
      .update(updatePayload)
      .eq('id', req.user.id)
      .select('*')
      .single();

    if (error && writer !== req.supabase) {
      const adminRes = await writer
        .from(meta.tableName)
        .update(updatePayload)
        .eq('id', req.user.id)
        .select('*')
        .single();
      updated = adminRes.data;
      error = adminRes.error;
    }

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    if (meta.tableName !== 'profiles') {
      await syncToLowercaseProfileIfExists(req.supabase, req.user.id, {
        username,
        full_name,
        bio,
        interests,
        is_private,
        avatar_url,
        onboarding_completed: true,
      }).catch(() => null);
    }

    res.json({
      profile: {
        ...normalizeProfileRow(updated, req.user),
        onboarding_completed: true,
      },
    });
  })
);

export default router;
