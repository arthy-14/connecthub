import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, validateBody } from '../middleware/validate.js';
import { ensureDemoGraphForUser, getStoreProfile, persistDemoStore } from '../seed/demoFallbackStore.js';
import { emitToUsers } from '../services/signaling.js';
import { createNotification } from '../utils/helpers.js';
import { ensureLowercaseProfile, ensureLowercaseProfileById } from '../utils/profilesRepo.js';
import { handleSupabaseRouteError, isTableMissingFromSchema } from '../utils/tableResolver.js';

const router = Router();

const createConversationSchema = z.object({
  is_group: z.boolean().optional().default(false),
  name: z.string().max(80).optional().default(''),
  member_ids: z.array(z.string().uuid()).min(1).max(50),
});

const sendMessageSchema = z.object({
  message_type: z.enum(['text', 'image', 'video', 'audio', 'post_share', 'reel_share']).default('text'),
  content: z.string().max(4000).optional().default(''),
  media_url: z.string().max(1000).optional().default(''),
  media_duration_seconds: z.number().int().min(0).max(600).optional().default(0),
  reply_to_id: z.string().uuid().optional().nullable(),
});

router.get(
  '/conversations',
  requireAuth,
  asyncHandler(async (req, res) => {
    const search = (req.query.q || '').toString().trim().toLowerCase();

    if (await isTableMissingFromSchema('conversation_members')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const myMems = store.conversation_members.filter((m) => m.user_id === req.user.id);
      const lastReadMap = new Map(myMems.map((m) => [m.conversation_id, m.last_read_at]));

      const enriched = myMems
        .map((mem) => {
          const conv = store.conversations.find((c) => c.id === mem.conversation_id);
          if (!conv) return null;
          const members = store.conversation_members
            .filter((m) => m.conversation_id === conv.id)
            .map((m) => ({ ...m, profile: getStoreProfile(m.user_id) }));
          const lastRead = lastReadMap.get(conv.id) || conv.created_at;
          const unreadCount = store.messages.filter(
            (msg) =>
              msg.conversation_id === conv.id &&
              msg.sender_id !== req.user.id &&
              new Date(msg.created_at).getTime() > new Date(lastRead).getTime()
          ).length;
          return { ...conv, members, unread_count: unreadCount };
        })
        .filter(Boolean)
        .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());

      const filtered = search
        ? enriched.filter((c) => {
            const nameMatch = (c.name || '').toLowerCase().includes(search);
            const memberMatch = (c.members || []).some(
              (m) =>
                m.user_id !== req.user.id &&
                ((m.profile?.username || '').toLowerCase().includes(search) ||
                  (m.profile?.full_name || '').toLowerCase().includes(search))
            );
            return nameMatch || memberMatch;
          })
        : enriched;

      return res.json({ conversations: filtered });
    }

    const { data: memberships, error } = await req.supabase
      .from('conversation_members')
      .select('conversation_id, last_read_at')
      .eq('user_id', req.user.id);

    if (error) return handleSupabaseRouteError(res, error, 'conversations');
    const convIds = (memberships || []).map((m) => m.conversation_id);
    if (convIds.length === 0) return res.json({ conversations: [] });

    const lastReadMap = new Map(memberships.map((m) => [m.conversation_id, m.last_read_at]));

    const { data: conversations, error: convErr } = await req.supabase
      .from('conversations')
      .select(
        `*,
        members:conversation_members(user_id, role, last_read_at, profile:profiles!conversation_members_user_id_fkey(id, username, full_name, avatar_url, is_online, last_seen_at, is_verified))`
      )
      .in('id', convIds)
      .order('last_message_at', { ascending: false });

    if (convErr) return handleSupabaseRouteError(res, convErr, 'conversations');

    // Compute unread counts per conversation
    const enriched = await Promise.all(
      (conversations || []).map(async (conv) => {
        const lastRead = lastReadMap.get(conv.id) || conv.created_at;
        const { count } = await req.supabase
          .from('messages')
          .select('*', { count: 'exact', head: true })
          .eq('conversation_id', conv.id)
          .neq('sender_id', req.user.id)
          .gt('created_at', lastRead);

        return {
          ...conv,
          unread_count: count || 0,
        };
      })
    );

    const filtered = search
      ? enriched.filter((c) => {
          const nameMatch = (c.name || '').toLowerCase().includes(search);
          const memberMatch = (c.members || []).some(
            (m) =>
              m.user_id !== req.user.id &&
              ((m.profile?.username || '').toLowerCase().includes(search) ||
                (m.profile?.full_name || '').toLowerCase().includes(search))
          );
          return nameMatch || memberMatch;
        })
      : enriched;

    res.json({ conversations: filtered });
  })
);

router.post(
  '/conversations',
  requireAuth,
  validateBody(createConversationSchema),
  asyncHandler(async (req, res) => {
    const { is_group, name, member_ids } = req.validatedBody;
    const uniqueMembers = [...new Set([req.user.id, ...member_ids])];

    if (await isTableMissingFromSchema('conversations')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      if (!is_group && uniqueMembers.length === 2) {
        const otherId = uniqueMembers.find((id) => id !== req.user.id);
        const myConvs = store.conversation_members.filter((m) => m.user_id === req.user.id).map((m) => m.conversation_id);
        const shared = store.conversation_members.find((m) => m.user_id === otherId && myConvs.includes(m.conversation_id));
        if (shared) {
          const direct = store.conversations.find((c) => c.id === shared.conversation_id && !c.is_group);
          if (direct) return res.json({ conversationId: direct.id, existing: true });
        }
      }

      const finalIsGroup = is_group || uniqueMembers.length > 2;
      const nowIso = new Date().toISOString();
      const conv = {
        id: globalThis.crypto.randomUUID(),
        is_group: finalIsGroup,
        name: finalIsGroup ? name || 'New Group' : '',
        avatar_url: '',
        created_by: req.user.id,
        last_message_preview: '',
        last_message_at: nowIso,
        created_at: nowIso,
      };
      store.conversations.unshift(conv);
      for (const uid of uniqueMembers) {
        store.conversation_members.push({
          id: globalThis.crypto.randomUUID(),
          conversation_id: conv.id,
          user_id: uid,
          role: uid === req.user.id ? 'admin' : 'member',
          last_read_at: nowIso,
        });
      }
      persistDemoStore();
      return res.status(201).json({ conversationId: conv.id, conversation: conv });
    }

    // If 1:1 chat, check if direct conversation already exists
    if (!is_group && uniqueMembers.length === 2) {
      const otherId = uniqueMembers.find((id) => id !== req.user.id);
      const { data: myConvs } = await req.supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', req.user.id);

      const myConvIds = (myConvs || []).map((c) => c.conversation_id);
      if (myConvIds.length > 0) {
        const { data: shared } = await req.supabase
          .from('conversation_members')
          .select('conversation_id, conversations!inner(id, is_group)')
          .eq('user_id', otherId)
          .in('conversation_id', myConvIds);

        const existingDirect = (shared || []).find((row) => row.conversations?.is_group === false);
        if (existingDirect) {
          return res.json({ conversationId: existingDirect.conversation_id, existing: true });
        }
      }
    }

    const finalIsGroup = is_group || uniqueMembers.length > 2;

    if (!finalIsGroup && uniqueMembers.length === 2) {
      const otherId = uniqueMembers.find((id) => id !== req.user.id);
      const { data: blockedRow } = await req.supabase
        .from('blocked_users')
        .select('id')
        .or(`and(blocker_id.eq.${req.user.id},blocked_id.eq.${otherId}),and(blocker_id.eq.${otherId},blocked_id.eq.${req.user.id})`)
        .maybeSingle();
      if (blockedRow) {
        return res.status(403).json({ error: 'Messaging is unavailable because one user has blocked the other.' });
      }
    }

    const syncResults = await Promise.all(
      uniqueMembers.map((uid) =>
        uid === req.user.id ? ensureLowercaseProfile(req.supabase, req.user) : ensureLowercaseProfileById(req.supabase, uid)
      )
    );
    const syncErr = syncResults.find((r) => r?.error)?.error;
    if (syncErr) return handleSupabaseRouteError(res, syncErr, 'profiles');

    const { data: conversation, error: convErr } = await req.supabase
      .from('conversations')
      .insert({
        is_group: finalIsGroup,
        name: finalIsGroup ? name || 'New Group' : '',
        created_by: req.user.id,
      })
      .select('*')
      .single();

    if (convErr) return handleSupabaseRouteError(res, convErr, 'conversations');

    const memberRows = uniqueMembers.map((uid) => ({
      conversation_id: conversation.id,
      user_id: uid,
      role: uid === req.user.id ? 'admin' : 'member',
    }));

    const { error: memErr } = await req.supabase.from('conversation_members').insert(memberRows);
    if (memErr) return handleSupabaseRouteError(res, memErr, 'conversation_members');

    res.status(201).json({ conversationId: conversation.id, conversation });
  })
);

router.get(
  '/conversations/:id/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('messages')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const msgs = store.messages
        .filter((m) => m.conversation_id === req.params.id)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        .slice(-100)
        .map((m) => ({
          ...m,
          sender: getStoreProfile(m.sender_id),
          reactions: store.message_reactions.filter((r) => r.message_id === m.id),
        }));
      return res.json({ messages: msgs });
    }

    const { data, error } = await req.supabase
      .from('messages')
      .select(
        `*,
        sender:profiles!messages_sender_id_fkey(id, username, full_name, avatar_url, is_verified),
        reactions:message_reactions(id, user_id, emoji)`
      )
      .eq('conversation_id', req.params.id)
      .order('created_at', { ascending: true })
      .limit(100);

    if (error) return handleSupabaseRouteError(res, error, 'conversations');
    res.json({ messages: data || [] });
  })
);

router.post(
  '/conversations/:id/messages',
  requireAuth,
  validateBody(sendMessageSchema),
  asyncHandler(async (req, res) => {
    const conversationId = req.params.id;
    const { message_type, content, media_url, media_duration_seconds, reply_to_id } = req.validatedBody;

    if (message_type === 'text' && !content.trim()) {
      return res.status(400).json({ error: 'Message text cannot be empty' });
    }
    if (['image', 'video', 'audio'].includes(message_type) && !media_url) {
      return res.status(400).json({ error: 'Media attachment URL is required' });
    }

    if (await isTableMissingFromSchema('messages')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const nowIso = new Date().toISOString();
      const msg = {
        id: globalThis.crypto.randomUUID(),
        conversation_id: conversationId,
        sender_id: req.user.id,
        message_type,
        content,
        media_url,
        media_duration_seconds,
        reply_to_id: reply_to_id || null,
        delivered_to: [req.user.id],
        seen_by: [req.user.id],
        is_deleted: false,
        created_at: nowIso,
      };
      store.messages.push(msg);

      const conv = store.conversations.find((c) => c.id === conversationId);
      if (conv) {
        conv.last_message_at = nowIso;
        conv.last_message_preview =
          message_type === 'text' ? content.slice(0, 120) : `Sent a ${message_type}`;
      }

      const otherMembers = store.conversation_members
        .filter((m) => m.conversation_id === conversationId && m.user_id !== req.user.id)
        .map((m) => m.user_id);

      for (const uid of otherMembers) {
        store.notifications.unshift({
          id: globalThis.crypto.randomUUID(),
          recipient_id: uid,
          actor_id: req.user.id,
          type: 'message',
          entity_type: 'conversation',
          entity_id: conversationId,
          message: message_type === 'text' ? content.slice(0, 80) : `sent a ${message_type}`,
          is_read: false,
          created_at: nowIso,
        });
      }
      persistDemoStore();

      const enrichedMsg = { ...msg, sender: getStoreProfile(req.user.id, req.user), reactions: [] };
      emitToUsers(otherMembers, {
        type: 'chat-event',
        conversationId,
        message: enrichedMsg,
      });
      emitToUsers(otherMembers, { type: 'notification-event' });

      return res.status(201).json({ message: enrichedMsg });
    }

    const { data: msg, error } = await req.supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: req.user.id,
        message_type,
        content,
        media_url,
        media_duration_seconds,
        reply_to_id: reply_to_id || null,
        delivered_to: [req.user.id],
        seen_by: [req.user.id],
      })
      .select(
        `*,
        sender:profiles!messages_sender_id_fkey(id, username, full_name, avatar_url, is_verified),
        reactions:message_reactions(id, user_id, emoji)`
      )
      .single();

    if (error) return handleSupabaseRouteError(res, error, 'conversations');

    // Notify other conversation members
    const { data: members } = await req.supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId)
      .neq('user_id', req.user.id);

    for (const m of members || []) {
      await createNotification(req.supabase, {
        recipient_id: m.user_id,
        actor_id: req.user.id,
        type: 'message',
        entity_type: 'conversation',
        entity_id: conversationId,
        message: message_type === 'text' ? content.slice(0, 80) : `sent a ${message_type}`,
      });
    }

    emitToUsers(
      (members || []).map((m) => m.user_id),
      { type: 'chat-event', conversationId, message: msg }
    );
    emitToUsers(
      (members || []).map((m) => m.user_id),
      { type: 'notification-event' }
    );

    res.status(201).json({ message: msg });
  })
);

router.post(
  '/messages/:id/react',
  requireAuth,
  validateBody(z.object({ emoji: z.string().min(1).max(16) })),
  asyncHandler(async (req, res) => {
    const { emoji } = req.validatedBody;
    if (await isTableMissingFromSchema('message_reactions')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const existingIdx = store.message_reactions.findIndex(
        (r) => r.message_id === req.params.id && r.user_id === req.user.id && r.emoji === emoji
      );
      if (existingIdx >= 0) {
        store.message_reactions.splice(existingIdx, 1);
        persistDemoStore();
        return res.json({ toggled: 'removed' });
      }
      store.message_reactions.push({
        id: globalThis.crypto.randomUUID(),
        message_id: req.params.id,
        user_id: req.user.id,
        emoji,
      });
      persistDemoStore();
      return res.json({ toggled: 'added' });
    }

    const { data: existing } = await req.supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', req.params.id)
      .eq('user_id', req.user.id)
      .eq('emoji', emoji)
      .maybeSingle();

    if (existing) {
      await req.supabase.from('message_reactions').delete().eq('id', existing.id);
      return res.json({ toggled: 'removed' });
    }

    const { error } = await req.supabase.from('message_reactions').insert({
      message_id: req.params.id,
      user_id: req.user.id,
      emoji,
    });
    if (error) return handleSupabaseRouteError(res, error, 'conversations');
    res.json({ toggled: 'added' });
  })
);

router.delete(
  '/messages/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (await isTableMissingFromSchema('messages')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const target = store.messages.find((m) => m.id === req.params.id && m.sender_id === req.user.id);
      if (!target) return res.status(404).json({ error: 'Message not found or not authorized' });
      target.is_deleted = true;
      target.content = 'Message deleted';
      target.media_url = '';
      persistDemoStore();
      return res.json({ deleted: true });
    }

    const { data, error } = await req.supabase
      .from('messages')
      .update({ is_deleted: true, content: 'Message deleted', media_url: '' })
      .eq('id', req.params.id)
      .eq('sender_id', req.user.id)
      .select('id');

    if (error) return handleSupabaseRouteError(res, error, 'conversations');
    if (!data || data.length === 0) return res.status(404).json({ error: 'Message not found or not authorized' });
    res.json({ deleted: true });
  })
);

router.post(
  '/conversations/:id/seen',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = req.params.id;
    if (await isTableMissingFromSchema('messages')) {
      const store = await ensureDemoGraphForUser(req.user.id, req.user);
      const mem = store.conversation_members.find(
        (m) => m.conversation_id === conversationId && m.user_id === req.user.id
      );
      if (mem) mem.last_read_at = new Date().toISOString();
      for (const m of store.messages) {
        if (m.conversation_id === conversationId && m.sender_id !== req.user.id) {
          if (!m.seen_by.includes(req.user.id)) m.seen_by.push(req.user.id);
          if (!m.delivered_to.includes(req.user.id)) m.delivered_to.push(req.user.id);
        }
      }
      persistDemoStore();
      return res.json({ seen: true });
    }

    await req.supabase
      .from('conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('user_id', req.user.id);

    // Mark unread messages as seen_by current user
    const { data: msgs } = await req.supabase
      .from('messages')
      .select('id, seen_by, delivered_to')
      .eq('conversation_id', conversationId)
      .neq('sender_id', req.user.id)
      .limit(50);

    for (const m of msgs || []) {
      const seenSet = new Set(m.seen_by || []);
      const deliveredSet = new Set(m.delivered_to || []);
      if (!seenSet.has(req.user.id)) {
        seenSet.add(req.user.id);
        deliveredSet.add(req.user.id);
        await req.supabase
          .from('messages')
          .update({ seen_by: Array.from(seenSet), delivered_to: Array.from(deliveredSet) })
          .eq('id', m.id);
      }
    }

    res.json({ seen: true });
  })
);

export default router;
