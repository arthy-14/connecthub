import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { emitToUsers } from '../services/signaling.js';
import { createNotification } from '../utils/helpers.js';
import { ensureLowercaseProfile, ensureLowercaseProfileById } from '../utils/profilesRepo.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

const startCallSchema = z.object({
  conversation_id: z.string().uuid().optional().nullable(),
  callee_ids: z.array(z.string().uuid()).min(1).max(16),
  call_type: z.enum(['audio', 'video', 'group_video']),
});

const updateCallStatusSchema = z.object({
  status: z.enum(['ringing', 'connected', 'ended', 'rejected', 'missed', 'failed']),
});

router.get('/ice-servers', requireAuth, (_req, res) => {
  res.json({
    iceServers: env.iceServers,
    turnConfigured: Boolean(process.env.WEBRTC_TURN_URL),
  });
});

router.get(
  '/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('calls')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const calls = store.calls
        .filter((c) => {
          const isPart = store.call_participants.some((cp) => cp.call_id === c.id && cp.user_id === req.user.id);
          return c.caller_id === req.user.id || isPart;
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .map((c) => ({
          ...c,
          caller: getStoreProfile(c.caller_id),
          participants: store.call_participants
            .filter((cp) => cp.call_id === c.id)
            .map((cp) => ({ ...cp, profile: getStoreProfile(cp.user_id) })),
        }));
      return res.json({ calls });
    }

    const { data, error } = await req.supabase
      .from('calls')
      .select(
        `*,
        caller:profiles!calls_caller_id_fkey(id, username, full_name, avatar_url),
        participants:call_participants(user_id, status, joined_at, left_at, profile:profiles!call_participants_user_id_fkey(id, username, full_name, avatar_url))`
      )
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) {
      if (error.code === '42P17' || /infinite recursion/i.test(error.message || '')) {
        return res.json({
          calls: [],
          warning: 'Run supabase/FIX_PERMISSIONS_AND_SCHEMA.sql once in Supabase SQL Editor to resolve call_participants RLS recursion.',
        });
      }
      return handleSupabaseRouteError(res, error, 'calls');
    }
    res.json({ calls: data || [] });
  })
);

router.post(
  '/',
  requireAuth,
  validateBody(startCallSchema),
  asyncHandler(async (req, res) => {
    const { conversation_id, callee_ids, call_type } = req.validatedBody;
    const uniqueCallees = [...new Set(callee_ids.filter((id) => id !== req.user.id))];
    if (uniqueCallees.length === 0) {
      return res.status(400).json({ error: 'At least one recipient is required to start a call' });
    }

    if (await isTableMissingFromSchema('calls')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const nowIso = new Date().toISOString();
      const call = {
        id: globalThis.crypto.randomUUID(),
        conversation_id: conversation_id || null,
        caller_id: req.user.id,
        call_type,
        status: 'ringing',
        started_at: nowIso,
        duration_seconds: 0,
        created_at: nowIso,
      };
      store.calls.unshift(call);
      store.call_participants.push(
        { call_id: call.id, user_id: req.user.id, status: 'joined', joined_at: nowIso },
        ...uniqueCallees.map((uid) => ({ call_id: call.id, user_id: uid, status: 'invited' }))
      );
      for (const uid of uniqueCallees) {
        store.notifications.unshift({
          id: globalThis.crypto.randomUUID(),
          recipient_id: uid,
          actor_id: req.user.id,
          type: 'call',
          entity_type: 'call',
          entity_id: call.id,
          message: `started a ${call_type.replace('_', ' ')} call`,
          is_read: false,
          created_at: nowIso,
        });
      }
      persistDemoStore();
      emitToUsers(uniqueCallees, { type: 'notification-event' });
      return res.status(201).json({ call, iceServers: env.iceServers });
    }

    const syncResults = await Promise.all([
      ensureLowercaseProfile(req.supabase, req.user),
      ...uniqueCallees.map((uid) => ensureLowercaseProfileById(req.supabase, uid)),
    ]);
    const syncErr = syncResults.find((r) => r?.error)?.error;
    if (syncErr) return handleSupabaseRouteError(res, syncErr, 'profiles');

    const { data: call, error } = await req.supabase
      .from('calls')
      .insert({
        conversation_id: conversation_id || null,
        caller_id: req.user.id,
        call_type,
        status: 'ringing',
      })
      .select('*')
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'calls');

    const participantRows = [
      { call_id: call.id, user_id: req.user.id, status: 'joined', joined_at: new Date().toISOString() },
      ...uniqueCallees.map((uid) => ({ call_id: call.id, user_id: uid, status: 'invited' })),
    ];

    await req.supabase.from('call_participants').insert(participantRows);

    for (const uid of uniqueCallees) {
      await createNotification(req.supabase, {
        recipient_id: uid,
        actor_id: req.user.id,
        type: 'call',
        entity_type: 'call',
        entity_id: call.id,
        message: `started a ${call_type.replace('_', ' ')} call`,
      });
    }

    res.status(201).json({ call, iceServers: env.iceServers });
  })
);

router.patch(
  '/:id/status',
  requireAuth,
  validateBody(updateCallStatusSchema),
  asyncHandler(async (req, res) => {
    const callId = req.params.id;
    const { status } = req.validatedBody;

    if (await isTableMissingFromSchema('calls')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const existing = store.calls.find((c) => c.id === callId);
      if (!existing) return res.status(404).json({ error: 'Call not found' });
      const now = new Date();
      existing.status = status;
      if (status === 'connected' && !existing.connected_at) existing.connected_at = now.toISOString();
      if (['ended', 'rejected', 'missed', 'failed'].includes(status)) {
        existing.ended_at = now.toISOString();
        if (existing.connected_at) {
          existing.duration_seconds = Math.max(0, Math.round((now.getTime() - new Date(existing.connected_at).getTime()) / 1000));
        }
      }
      persistDemoStore();
      return res.json({ call: existing });
    }

    const { data: existing, error: fetchErr } = await req.supabase.from('calls').select('*').eq('id', callId).single();
    if (fetchErr || !existing) return res.status(404).json({ error: 'Call not found' });

    const patch = { status };
    const now = new Date();
    if (status === 'connected' && !existing.connected_at) {
      patch.connected_at = now.toISOString();
    }
    if (['ended', 'rejected', 'missed', 'failed'].includes(status)) {
      patch.ended_at = now.toISOString();
      if (existing.connected_at) {
        patch.duration_seconds = Math.max(0, Math.round((now.getTime() - new Date(existing.connected_at).getTime()) / 1000));
      }
    }

    const { data: updated, error } = await req.supabase.from('calls').update(patch).eq('id', callId).select('*').single();
    if (error) return handleSupabaseRouteError(res, error, 'calls');

    if (status === 'connected') {
      await req.supabase
        .from('call_participants')
        .update({ status: 'joined', joined_at: now.toISOString() })
        .eq('call_id', callId)
        .eq('user_id', req.user.id);
    } else if (status === 'rejected') {
      await req.supabase
        .from('call_participants')
        .update({ status: 'declined', left_at: now.toISOString() })
        .eq('call_id', callId)
        .eq('user_id', req.user.id);
    } else if (status === 'ended') {
      await req.supabase
        .from('call_participants')
        .update({ status: 'left', left_at: now.toISOString() })
        .eq('call_id', callId)
        .eq('user_id', req.user.id);
    }

    res.json({ call: updated });
  })
);

export default router;
