-- ============================================================================
-- ConnectHub: authenticated profile/post permissions repair
-- Non-destructive; RLS remains enabled; anon receives no table write privileges.
-- Run only in the Supabase SQL Editor after 001-006 migrations.
-- ============================================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;

CREATE OR REPLACE FUNCTION public.is_call_caller(cid UUID, uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.calls
    WHERE id = cid AND caller_id = uid
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_blocked_between(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.can_view_user_content(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_conversation_member(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_call_participant(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_call_caller(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_blocked_between(UUID, UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_view_user_content(UUID, UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_conversation_member(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_call_participant(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_call_caller(UUID, UUID) TO authenticated, service_role;

-- Explicit authenticated privileges. No broad table grant is used.
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT ON public.admin_roles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.user_settings TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.followers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.follow_requests TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.close_friends TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.blocked_users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.posts TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.post_likes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.comments TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.comment_replies TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_collections TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.saved_posts TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.stories TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.story_views TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reels TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.reel_likes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.reel_comments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversation_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.calls TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.call_participants TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.reports TO authenticated;

-- anon remains read-only where public discovery is explicitly desired.
-- No anon INSERT, UPDATE or DELETE privilege is granted above.
GRANT SELECT ON public.profiles TO anon;
GRANT SELECT ON public.posts TO anon;
GRANT SELECT ON public.reels TO anon;
GRANT SELECT ON public.comments TO anon;
GRANT SELECT ON public.comment_replies TO anon;
GRANT SELECT ON public.post_likes TO anon;
GRANT SELECT ON public.reel_likes TO anon;
GRANT SELECT ON public.reel_comments TO anon;
GRANT SELECT ON public.followers TO anon;

-- Keep RLS enabled on the tables used by registered accounts.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.close_friends ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comment_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reel_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reel_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- Profiles: an authenticated user may read public profiles and manage only own row.
DROP POLICY IF EXISTS "Profiles viewable unless blocked" ON public.profiles;
CREATE POLICY "Profiles viewable unless blocked"
  ON public.profiles FOR SELECT
  USING (
    auth.uid() = id
    OR public.is_admin(auth.uid())
    OR (NOT is_suspended AND NOT public.is_blocked_between(auth.uid(), id))
  );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id OR public.is_admin(auth.uid()))
  WITH CHECK (auth.uid() = id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users can view own admin role" ON public.admin_roles;
CREATE POLICY "Users can view own admin role"
  ON public.admin_roles FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- Settings: owner-only operations.
DROP POLICY IF EXISTS "Users manage own settings" ON public.user_settings;
DROP POLICY IF EXISTS "Users select own settings" ON public.user_settings;
DROP POLICY IF EXISTS "Users insert own settings" ON public.user_settings;
DROP POLICY IF EXISTS "Users update own settings" ON public.user_settings;
CREATE POLICY "Users select own settings"
  ON public.user_settings FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own settings"
  ON public.user_settings FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own settings"
  ON public.user_settings FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Posts: owner insert/update/delete; readable according to privacy and blocks.
DROP POLICY IF EXISTS "Posts visible per privacy and blocks" ON public.posts;
CREATE POLICY "Posts visible per privacy and blocks"
  ON public.posts FOR SELECT
  USING (
    (NOT is_archived AND public.can_view_user_content(auth.uid(), user_id))
    OR auth.uid() = user_id
    OR public.is_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Users can create own posts" ON public.posts;
CREATE POLICY "Users can create own posts"
  ON public.posts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins can update posts" ON public.posts;
CREATE POLICY "Users or admins can update posts"
  ON public.posts FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()))
  WITH CHECK (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users or admins can delete posts" ON public.posts;
CREATE POLICY "Users or admins can delete posts"
  ON public.posts FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- Likes and comments.
DROP POLICY IF EXISTS "Post likes readable if post readable" ON public.post_likes;
CREATE POLICY "Post likes readable if post readable"
  ON public.post_likes FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_id AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Users can like readable posts" ON public.post_likes;
CREATE POLICY "Users can like readable posts"
  ON public.post_likes FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_id AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Users can unlike own likes" ON public.post_likes;
CREATE POLICY "Users can unlike own likes"
  ON public.post_likes FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Comments readable if post readable" ON public.comments;
CREATE POLICY "Comments readable if post readable"
  ON public.comments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_id AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Users can comment on readable posts" ON public.comments;
CREATE POLICY "Users can comment on readable posts"
  ON public.comments FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_id
        AND NOT p.comments_disabled
        AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Comment owners or post owners or admins can delete comments" ON public.comments;
CREATE POLICY "Comment owners or post owners or admins can delete comments"
  ON public.comments FOR DELETE
  USING (
    auth.uid() = user_id
    OR public.is_admin(auth.uid())
    OR EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Replies readable if comment readable" ON public.comment_replies;
CREATE POLICY "Replies readable if comment readable"
  ON public.comment_replies FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.comments c
      JOIN public.posts p ON p.id = c.post_id
      WHERE c.id = comment_id
        AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Users can create comment replies" ON public.comment_replies;
CREATE POLICY "Users can create comment replies"
  ON public.comment_replies FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.comments c
      JOIN public.posts p ON p.id = c.post_id
      WHERE c.id = comment_id
        AND NOT p.comments_disabled
        AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Reply owners or admins can delete replies" ON public.comment_replies;
CREATE POLICY "Reply owners or admins can delete replies"
  ON public.comment_replies FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Active stories visible per privacy and close friends" ON public.stories;
CREATE POLICY "Active stories visible per privacy and close friends"
  ON public.stories FOR SELECT
  USING (
    auth.uid() = user_id
    OR public.is_admin(auth.uid())
    OR (
      expires_at > NOW()
      AND public.can_view_user_content(auth.uid(), user_id)
      AND (
        close_friends_only = FALSE
        OR EXISTS (
          SELECT 1 FROM public.close_friends cf
          WHERE cf.user_id = stories.user_id AND cf.friend_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "Users create own stories" ON public.stories;
CREATE POLICY "Users create own stories"
  ON public.stories FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins delete stories" ON public.stories;
CREATE POLICY "Users or admins delete stories"
  ON public.stories FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Story owner and viewer see story views" ON public.story_views;
CREATE POLICY "Story owner and viewer see story views"
  ON public.story_views FOR SELECT
  USING (
    auth.uid() = viewer_id
    OR EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_id AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users record own story views and reactions" ON public.story_views;
CREATE POLICY "Users record own story views and reactions"
  ON public.story_views FOR INSERT WITH CHECK (auth.uid() = viewer_id);

DROP POLICY IF EXISTS "Users update own story reaction" ON public.story_views;
CREATE POLICY "Users update own story reaction"
  ON public.story_views FOR UPDATE
  USING (auth.uid() = viewer_id)
  WITH CHECK (auth.uid() = viewer_id);

DROP POLICY IF EXISTS "Reels visible per privacy" ON public.reels;
CREATE POLICY "Reels visible per privacy"
  ON public.reels FOR SELECT
  USING (public.can_view_user_content(auth.uid(), user_id) OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users create own reels" ON public.reels;
CREATE POLICY "Users create own reels"
  ON public.reels FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins update/delete reels" ON public.reels;
DROP POLICY IF EXISTS "Users or admins update reels" ON public.reels;
CREATE POLICY "Users or admins update reels"
  ON public.reels FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()))
  WITH CHECK (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users or admins delete reels" ON public.reels;
CREATE POLICY "Users or admins delete reels"
  ON public.reels FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Reel likes visible" ON public.reel_likes;
CREATE POLICY "Reel likes visible"
  ON public.reel_likes FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users manage own reel likes" ON public.reel_likes;
CREATE POLICY "Users manage own reel likes"
  ON public.reel_likes FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users remove own reel likes" ON public.reel_likes;
CREATE POLICY "Users remove own reel likes"
  ON public.reel_likes FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Reel comments visible" ON public.reel_comments;
CREATE POLICY "Reel comments visible"
  ON public.reel_comments FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users create reel comments" ON public.reel_comments;
CREATE POLICY "Users create reel comments"
  ON public.reel_comments FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins delete reel comments" ON public.reel_comments;
CREATE POLICY "Users or admins delete reel comments"
  ON public.reel_comments FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- Follow relationships.
DROP POLICY IF EXISTS "Followers readable by authenticated users" ON public.followers;
CREATE POLICY "Followers readable by authenticated users"
  ON public.followers FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users can follow public profiles or via accepted request" ON public.followers;
DROP POLICY IF EXISTS "Users can follow public profiles" ON public.followers;
CREATE POLICY "Users can follow public profiles"
  ON public.followers FOR INSERT
  WITH CHECK (
    NOT public.is_blocked_between(follower_id, following_id)
    AND (
      (
        auth.uid() = follower_id
        AND EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = following_id AND p.is_private = FALSE AND p.is_suspended = FALSE
        )
      )
      OR (
        auth.uid() = following_id
        AND EXISTS (
          SELECT 1 FROM public.follow_requests fr
          WHERE fr.requester_id = follower_id AND fr.target_id = auth.uid() AND fr.status = 'accepted'
        )
      )
    )
  );

DROP POLICY IF EXISTS "Users can unfollow or remove follower" ON public.followers;
CREATE POLICY "Users can unfollow or remove follower"
  ON public.followers FOR DELETE
  USING (auth.uid() = follower_id OR auth.uid() = following_id);

DROP POLICY IF EXISTS "Follow requests visible to requester or target" ON public.follow_requests;
CREATE POLICY "Follow requests visible to requester or target"
  ON public.follow_requests FOR SELECT
  USING (auth.uid() = requester_id OR auth.uid() = target_id);

DROP POLICY IF EXISTS "Users can create follow requests" ON public.follow_requests;
CREATE POLICY "Users can create follow requests"
  ON public.follow_requests FOR INSERT
  WITH CHECK (
    auth.uid() = requester_id
    AND NOT public.is_blocked_between(auth.uid(), target_id)
  );

DROP POLICY IF EXISTS "Target can update follow request" ON public.follow_requests;
CREATE POLICY "Target can update follow request"
  ON public.follow_requests FOR UPDATE
  USING (auth.uid() = target_id)
  WITH CHECK (auth.uid() = target_id);

DROP POLICY IF EXISTS "Requester or target can delete follow request" ON public.follow_requests;
CREATE POLICY "Requester or target can delete follow request"
  ON public.follow_requests FOR DELETE
  USING (auth.uid() = requester_id OR auth.uid() = target_id);

DROP POLICY IF EXISTS "Users manage own close friends" ON public.close_friends;
DROP POLICY IF EXISTS "Users select own close friends" ON public.close_friends;
DROP POLICY IF EXISTS "Users insert own close friends" ON public.close_friends;
DROP POLICY IF EXISTS "Users delete own close friends" ON public.close_friends;
CREATE POLICY "Users select own close friends"
  ON public.close_friends FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own close friends"
  ON public.close_friends FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own close friends"
  ON public.close_friends FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own blocked users" ON public.blocked_users;
DROP POLICY IF EXISTS "Users select own blocked users" ON public.blocked_users;
DROP POLICY IF EXISTS "Users insert own blocked users" ON public.blocked_users;
DROP POLICY IF EXISTS "Users delete own blocked users" ON public.blocked_users;
CREATE POLICY "Users select own blocked users"
  ON public.blocked_users FOR SELECT USING (auth.uid() = blocker_id);
CREATE POLICY "Users insert own blocked users"
  ON public.blocked_users FOR INSERT WITH CHECK (auth.uid() = blocker_id);
CREATE POLICY "Users delete own blocked users"
  ON public.blocked_users FOR DELETE USING (auth.uid() = blocker_id);

-- Saved posts/collections, stories/reels and chat rely on existing migration
-- policies when present; owner-only core policies are enforced below.
DROP POLICY IF EXISTS "Users manage own saved collections" ON public.saved_collections;
DROP POLICY IF EXISTS "Users select own saved collections" ON public.saved_collections;
DROP POLICY IF EXISTS "Users insert own saved collections" ON public.saved_collections;
DROP POLICY IF EXISTS "Users update own saved collections" ON public.saved_collections;
DROP POLICY IF EXISTS "Users delete own saved collections" ON public.saved_collections;
CREATE POLICY "Users select own saved collections"
  ON public.saved_collections FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own saved collections"
  ON public.saved_collections FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own saved collections"
  ON public.saved_collections FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own saved collections"
  ON public.saved_collections FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own saved posts" ON public.saved_posts;
DROP POLICY IF EXISTS "Users select own saved posts" ON public.saved_posts;
DROP POLICY IF EXISTS "Users insert own saved posts" ON public.saved_posts;
DROP POLICY IF EXISTS "Users delete own saved posts" ON public.saved_posts;
CREATE POLICY "Users select own saved posts"
  ON public.saved_posts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own saved posts"
  ON public.saved_posts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own saved posts"
  ON public.saved_posts FOR DELETE USING (auth.uid() = user_id);

-- Conversations and messages.
DROP POLICY IF EXISTS "Conversation members view conversations" ON public.conversations;
CREATE POLICY "Conversation members view conversations"
  ON public.conversations FOR SELECT
  USING (public.is_conversation_member(id, auth.uid()) OR created_by = auth.uid());

DROP POLICY IF EXISTS "Authenticated users create conversations" ON public.conversations;
CREATE POLICY "Authenticated users create conversations"
  ON public.conversations FOR INSERT
  WITH CHECK (auth.uid() = created_by);

DROP POLICY IF EXISTS "Conversation members update conversation" ON public.conversations;
CREATE POLICY "Conversation members update conversation"
  ON public.conversations FOR UPDATE
  USING (public.is_conversation_member(id, auth.uid()) OR created_by = auth.uid())
  WITH CHECK (public.is_conversation_member(id, auth.uid()) OR created_by = auth.uid());

DROP POLICY IF EXISTS "Members view conversation memberships" ON public.conversation_members;
CREATE POLICY "Members view conversation memberships"
  ON public.conversation_members FOR SELECT
  USING (public.is_conversation_member(conversation_id, auth.uid()) OR user_id = auth.uid());

DROP POLICY IF EXISTS "Members add conversation members" ON public.conversation_members;
CREATE POLICY "Members add conversation members"
  ON public.conversation_members FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id AND c.created_by = auth.uid()
    )
    OR public.is_conversation_member(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Members update own membership" ON public.conversation_members;
CREATE POLICY "Members update own membership"
  ON public.conversation_members FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Members view messages" ON public.messages;
CREATE POLICY "Members view messages"
  ON public.messages FOR SELECT
  USING (public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Members send messages" ON public.messages;
CREATE POLICY "Members send messages"
  ON public.messages FOR INSERT
  WITH CHECK (
    auth.uid() = sender_id
    AND public.is_conversation_member(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Senders or members update messages (delete/seen)" ON public.messages;
DROP POLICY IF EXISTS "Senders update own messages" ON public.messages;
CREATE POLICY "Senders update own messages"
  ON public.messages FOR UPDATE
  USING (auth.uid() = sender_id)
  WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "Members update seen state" ON public.messages;
CREATE POLICY "Members update seen state"
  ON public.messages FOR UPDATE
  USING (public.is_conversation_member(conversation_id, auth.uid()))
  WITH CHECK (public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Members view and manage message reactions" ON public.message_reactions;
DROP POLICY IF EXISTS "Members view message reactions" ON public.message_reactions;
CREATE POLICY "Members view message reactions"
  ON public.message_reactions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id
        AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users insert own message reactions" ON public.message_reactions;
CREATE POLICY "Users insert own message reactions"
  ON public.message_reactions FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id
        AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users delete own message reactions" ON public.message_reactions;
CREATE POLICY "Users delete own message reactions"
  ON public.message_reactions FOR DELETE
  USING (auth.uid() = user_id);

-- Notifications, calls and reports.
DROP POLICY IF EXISTS "Users view own notifications" ON public.notifications;
CREATE POLICY "Users view own notifications"
  ON public.notifications FOR SELECT
  USING (auth.uid() = recipient_id);

DROP POLICY IF EXISTS "Authenticated users trigger notifications" ON public.notifications;
CREATE POLICY "Authenticated users trigger notifications"
  ON public.notifications FOR INSERT
  WITH CHECK (auth.uid() = actor_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users mark own notifications read" ON public.notifications;
CREATE POLICY "Users mark own notifications read"
  ON public.notifications FOR UPDATE
  USING (auth.uid() = recipient_id)
  WITH CHECK (auth.uid() = recipient_id);

DROP POLICY IF EXISTS "Call participants view calls" ON public.calls;
CREATE POLICY "Call participants view calls"
  ON public.calls FOR SELECT
  USING (
    auth.uid() = caller_id
    OR public.is_call_participant(id, auth.uid())
    OR (
      conversation_id IS NOT NULL
      AND public.is_conversation_member(conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users start calls" ON public.calls;
CREATE POLICY "Users start calls"
  ON public.calls FOR INSERT WITH CHECK (auth.uid() = caller_id);

DROP POLICY IF EXISTS "Participants update call status" ON public.calls;
CREATE POLICY "Participants update call status"
  ON public.calls FOR UPDATE
  USING (
    auth.uid() = caller_id
    OR public.is_call_participant(id, auth.uid())
  )
  WITH CHECK (
    auth.uid() = caller_id
    OR public.is_call_participant(id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants view call participants" ON public.call_participants;
CREATE POLICY "Participants view call participants"
  ON public.call_participants FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_call_caller(call_id, auth.uid())
    OR public.is_call_participant(call_id, auth.uid())
  );

DROP POLICY IF EXISTS "Callers invite participants" ON public.call_participants;
CREATE POLICY "Callers invite participants"
  ON public.call_participants FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_call_caller(call_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants update own call state" ON public.call_participants;
CREATE POLICY "Participants update own call state"
  ON public.call_participants FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users create reports and view own; admins view all" ON public.reports;
CREATE POLICY "Users create reports and view own; admins view all"
  ON public.reports FOR SELECT
  USING (auth.uid() = reporter_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users create reports" ON public.reports;
CREATE POLICY "Users create reports"
  ON public.reports FOR INSERT
  WITH CHECK (auth.uid() = reporter_id);

DROP POLICY IF EXISTS "Admins manage reports" ON public.reports;
CREATE POLICY "Admins manage reports"
  ON public.reports FOR UPDATE
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Auth trigger: every confirmed or demo signup gets one canonical profile/settings row.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  raw_username TEXT;
  clean_username TEXT;
  final_username TEXT;
BEGIN
  raw_username := COALESCE(
    NEW.raw_user_meta_data->>'username',
    split_part(COALESCE(NEW.email, ''), '@', 1)
  );
  clean_username := regexp_replace(lower(raw_username), '[^a-z0-9._]', '', 'g');

  IF char_length(clean_username) < 3 THEN
    clean_username := 'user_' || substr(replace(NEW.id::text, '-', ''), 1, 8);
  END IF;

  final_username := left(clean_username, 30);
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE username = final_username AND id <> NEW.id
  ) THEN
    final_username := left(clean_username, 21) || '_' ||
                      substr(replace(NEW.id::text, '-', ''), 1, 6);
  END IF;

  INSERT INTO public.profiles (
    id, username, full_name, email, avatar_url, onboarding_completed
  )
  VALUES (
    NEW.id,
    final_username,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', ''),
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Non-destructive backfill: preserve every existing profile and settings row.
DO $$
BEGIN
  IF to_regclass('public."Profiles"') IS NOT NULL THEN
    INSERT INTO public.profiles (
      id, username, full_name, avatar_url, bio, onboarding_completed, created_at
    )
    SELECT
      p.id,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.profiles existing
          WHERE existing.username = p.username AND existing.id <> p.id
        )
        THEN left(p.username, 21) || '_' || substr(replace(p.id::text, '-', ''), 1, 6)
        ELSE p.username
      END,
      COALESCE(p.full_name, ''),
      p.avatar_url,
      COALESCE(p.bio, ''),
      TRUE,
      COALESCE(p.created_at, NOW())
    FROM public."Profiles" p
    WHERE p.id IN (SELECT id FROM auth.users)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

INSERT INTO public.profiles (
  id, username, full_name, email, avatar_url, onboarding_completed
)
SELECT
  u.id,
  CASE
    WHEN char_length(regexp_replace(
      lower(COALESCE(
        u.raw_user_meta_data->>'username',
        split_part(COALESCE(u.email, ''), '@', 1)
      )),
      '[^a-z0-9._]',
      '',
      'g'
    )) >= 3
    THEN left(regexp_replace(
      lower(COALESCE(
        u.raw_user_meta_data->>'username',
        split_part(COALESCE(u.email, ''), '@', 1)
      )),
      '[^a-z0-9._]',
      '',
      'g'
    ), 21) || '_' || substr(replace(u.id::text, '-', ''), 1, 6)
    ELSE 'user_' || substr(replace(u.id::text, '-', ''), 1, 8)
  END,
  COALESCE(u.raw_user_meta_data->>'full_name', ''),
  COALESCE(u.email, ''),
  COALESCE(u.raw_user_meta_data->>'avatar_url', ''),
  TRUE
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_settings (user_id)
SELECT p.id
FROM public.profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_settings s WHERE s.user_id = p.id
)
ON CONFLICT (user_id) DO NOTHING;

-- Readable SQL views preserve UUID columns while joining human-readable names/text.
CREATE OR REPLACE VIEW public.v_posts WITH (security_invoker = true) AS
SELECT p.id,p.user_id,pr.username AS author_username,pr.full_name AS author_full_name,
       p.caption,p.media_urls,p.hashtags,p.location,p.likes_count,p.comments_count,
       p.shares_count,p.views_count,p.comments_disabled,p.is_archived,p.created_at,p.updated_at
FROM public.posts p LEFT JOIN public.profiles pr ON pr.id=p.user_id;

CREATE OR REPLACE VIEW public.v_post_likes WITH (security_invoker = true) AS
SELECT pl.id,pl.post_id,pl.user_id,liker.username AS liked_by_username,
       author.username AS post_author_username,left(COALESCE(p.caption,''),120) AS post_caption,pl.created_at
FROM public.post_likes pl
LEFT JOIN public.profiles liker ON liker.id=pl.user_id
LEFT JOIN public.posts p ON p.id=pl.post_id
LEFT JOIN public.profiles author ON author.id=p.user_id;

CREATE OR REPLACE VIEW public.v_comments WITH (security_invoker = true) AS
SELECT c.id,c.post_id,c.user_id,commenter.username AS commenter_username,
       author.username AS post_author_username,left(COALESCE(p.caption,''),100) AS post_caption,
       c.content,c.created_at,c.updated_at
FROM public.comments c
LEFT JOIN public.profiles commenter ON commenter.id=c.user_id
LEFT JOIN public.posts p ON p.id=c.post_id
LEFT JOIN public.profiles author ON author.id=p.user_id;

CREATE OR REPLACE VIEW public.v_comment_replies WITH (security_invoker = true) AS
SELECT cr.id,cr.comment_id,c.post_id,cr.user_id,replier.username AS replier_username,
       commenter.username AS parent_commenter_username,left(COALESCE(c.content,''),100) AS parent_comment_text,
       cr.content AS reply_content,cr.created_at,cr.updated_at
FROM public.comment_replies cr
LEFT JOIN public.profiles replier ON replier.id=cr.user_id
LEFT JOIN public.comments c ON c.id=cr.comment_id
LEFT JOIN public.profiles commenter ON commenter.id=c.user_id;

CREATE OR REPLACE VIEW public.v_followers WITH (security_invoker = true) AS
SELECT f.id,f.follower_id,fp.username AS follower_username,fp.full_name AS follower_full_name,
       f.following_id,fgp.username AS following_username,fgp.full_name AS following_full_name,f.created_at
FROM public.followers f
LEFT JOIN public.profiles fp ON fp.id=f.follower_id
LEFT JOIN public.profiles fgp ON fgp.id=f.following_id;

CREATE OR REPLACE VIEW public.v_follow_requests WITH (security_invoker = true) AS
SELECT fr.id,fr.requester_id,rq.username AS requester_username,fr.target_id,tg.username AS target_username,
       fr.status,fr.created_at,fr.updated_at
FROM public.follow_requests fr
LEFT JOIN public.profiles rq ON rq.id=fr.requester_id
LEFT JOIN public.profiles tg ON tg.id=fr.target_id;

CREATE OR REPLACE VIEW public.v_stories WITH (security_invoker = true) AS
SELECT s.id,s.user_id,p.username AS author_username,s.media_url,s.media_type,s.caption,
       s.close_friends_only,s.views_count,s.expires_at,(s.expires_at<=NOW()) AS is_expired,s.created_at
FROM public.stories s LEFT JOIN public.profiles p ON p.id=s.user_id;

CREATE OR REPLACE VIEW public.v_reels WITH (security_invoker = true) AS
SELECT r.id,r.user_id,p.username AS creator_username,r.video_url,r.thumbnail_url,r.caption,
       r.audio_title,r.hashtags,r.views_count,r.likes_count,r.comments_count,r.shares_count,
       r.created_at,r.updated_at
FROM public.reels r LEFT JOIN public.profiles p ON p.id=r.user_id;

CREATE OR REPLACE VIEW public.v_messages WITH (security_invoker = true) AS
SELECT m.id,m.conversation_id,c.is_group,c.name AS conversation_name,m.sender_id,
       p.username AS sender_username,m.message_type,m.content,m.media_url,
       m.media_duration_seconds,m.reply_to_id,m.is_deleted,m.created_at
FROM public.messages m
LEFT JOIN public.profiles p ON p.id=m.sender_id
LEFT JOIN public.conversations c ON c.id=m.conversation_id;

CREATE OR REPLACE VIEW public.v_saved_posts WITH (security_invoker = true) AS
SELECT sp.id,sp.user_id,pf.username AS saved_by_username,sp.collection_id,sc.name AS collection_name,
       sp.post_id,left(COALESCE(po.caption,''),120) AS post_caption,
       sp.reel_id,left(COALESCE(r.caption,''),120) AS reel_caption,sp.created_at
FROM public.saved_posts sp
LEFT JOIN public.profiles pf ON pf.id=sp.user_id
LEFT JOIN public.saved_collections sc ON sc.id=sp.collection_id
LEFT JOIN public.posts po ON po.id=sp.post_id
LEFT JOIN public.reels r ON r.id=sp.reel_id;

CREATE OR REPLACE VIEW public.v_notifications WITH (security_invoker = true) AS
SELECT n.id,n.recipient_id,rp.username AS recipient_username,n.actor_id,
       ap.username AS actor_username,n.type,n.entity_type,n.entity_id,n.message,n.is_read,n.created_at
FROM public.notifications n
LEFT JOIN public.profiles rp ON rp.id=n.recipient_id
LEFT JOIN public.profiles ap ON ap.id=n.actor_id;

CREATE OR REPLACE VIEW public.v_calls WITH (security_invoker = true) AS
SELECT c.id,c.conversation_id,c.caller_id,p.username AS caller_username,c.call_type,c.status,
       c.duration_seconds,c.started_at,c.connected_at,c.ended_at,c.created_at
FROM public.calls c LEFT JOIN public.profiles p ON p.id=c.caller_id;

REVOKE ALL ON
  public.v_posts,public.v_post_likes,public.v_comments,public.v_comment_replies,
  public.v_followers,public.v_follow_requests,public.v_stories,public.v_reels,
  public.v_messages,public.v_saved_posts,public.v_notifications,public.v_calls
FROM anon;

GRANT SELECT ON
  public.v_posts,public.v_post_likes,public.v_comments,public.v_comment_replies,
  public.v_followers,public.v_follow_requests,public.v_stories,public.v_reels,
  public.v_messages,public.v_saved_posts,public.v_notifications,public.v_calls
TO authenticated, service_role;

-- Storage remains protected by owner-folder and bucket MIME policies.
INSERT INTO storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg','image/png','image/webp','image/gif']),
  ('covers', 'covers', true, 10485760, ARRAY['image/jpeg','image/png','image/webp']),
  ('posts', 'posts', true, 52428800, ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm']),
  ('stories', 'stories', true, 52428800, ARRAY['image/jpeg','image/png','image/webp','video/mp4','video/webm']),
  ('reels', 'reels', true, 52428800, ARRAY['video/mp4','video/webm','image/jpeg','image/png','image/webp']),
  ('chat-media', 'chat-media', false, 52428800,
   ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','audio/webm','audio/mp4','audio/ogg','audio/mpeg'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public social media readable" ON storage.objects;
CREATE POLICY "Public social media readable"
  ON storage.objects FOR SELECT
  USING (bucket_id IN ('avatars','covers','posts','stories','reels'));

DROP POLICY IF EXISTS "Authenticated users upload own social media" ON storage.objects;
CREATE POLICY "Authenticated users upload own social media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND bucket_id IN ('avatars','covers','posts','stories','reels')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users manage own uploaded social media" ON storage.objects;
CREATE POLICY "Users manage own uploaded social media"
  ON storage.objects FOR DELETE
  USING (
    auth.role() = 'authenticated'
    AND bucket_id IN ('avatars','covers','posts','stories','reels','chat-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Authenticated users upload chat media" ON storage.objects;
CREATE POLICY "Authenticated users upload chat media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Authenticated users read chat media" ON storage.objects;
CREATE POLICY "Authenticated users read chat media"
  ON storage.objects FOR SELECT
  USING (
    auth.role() = 'authenticated'
    AND bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Re-sync post/reel counter columns cleanly from real interaction rows
UPDATE public.posts p
SET
  likes_count = (SELECT COUNT(*)::int FROM public.post_likes pl WHERE pl.post_id = p.id),
  comments_count = (SELECT COUNT(*)::int FROM public.comments c WHERE c.post_id = p.id);

UPDATE public.reels r
SET
  likes_count = (SELECT COUNT(*)::int FROM public.reel_likes rl WHERE rl.reel_id = r.id),
  comments_count = (SELECT COUNT(*)::int FROM public.reel_comments rc WHERE rc.reel_id = r.id);

NOTIFY pgrst, 'reload schema';
