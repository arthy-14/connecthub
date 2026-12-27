-- ============================================================================
-- ConnectHub Migration 002: Row Level Security (RLS) & Access Control Helpers
-- ============================================================================

-- Helper: Check if a user is an administrator
CREATE OR REPLACE FUNCTION public.is_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_roles WHERE user_id = uid
  );
$$;

-- Helper: Check if either user blocked the other
CREATE OR REPLACE FUNCTION public.is_blocked_between(u1 UUID, u2 UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_users
    WHERE (blocker_id = u1 AND blocked_id = u2)
       OR (blocker_id = u2 AND blocked_id = u1)
  );
$$;

-- Helper: Check if viewer can view target user's content (public or accepted follower or self)
CREATE OR REPLACE FUNCTION public.can_view_user_content(viewer_id UUID, owner_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    viewer_id = owner_id
    OR (
      NOT public.is_blocked_between(viewer_id, owner_id)
      AND (
        EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = owner_id AND p.is_private = FALSE AND p.is_suspended = FALSE)
        OR EXISTS (SELECT 1 FROM public.followers f WHERE f.follower_id = viewer_id AND f.following_id = owner_id)
      )
    );
$$;

-- Helper: Check conversation membership
CREATE OR REPLACE FUNCTION public.is_conversation_member(conv_id UUID, uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id = conv_id AND user_id = uid
  );
$$;

-- Helper: Check call participant membership (prevents self-referential RLS recursion)
CREATE OR REPLACE FUNCTION public.is_call_participant(cid UUID, uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.call_participants
    WHERE call_id = cid AND user_id = uid
  );
$$;

-- Helper: Check whether user initiated the call (prevents calls <-> call_participants circular RLS recursion)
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

-- Enable RLS on all tables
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
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reel_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reel_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- PROFILES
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

-- ADMIN ROLES (Strict: users can only inspect their own role; never write)
DROP POLICY IF EXISTS "Users can view own admin role" ON public.admin_roles;
CREATE POLICY "Users can view own admin role"
  ON public.admin_roles FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- USER SETTINGS
DROP POLICY IF EXISTS "Users manage own settings" ON public.user_settings;
CREATE POLICY "Users manage own settings"
  ON public.user_settings FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- FOLLOWERS
DROP POLICY IF EXISTS "Followers readable by authenticated users" ON public.followers;
CREATE POLICY "Followers readable by authenticated users"
  ON public.followers FOR SELECT
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users can follow public profiles or via accepted request" ON public.followers;
CREATE POLICY "Users can follow public profiles or via accepted request"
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

-- FOLLOW REQUESTS
DROP POLICY IF EXISTS "Follow requests visible to requester or target" ON public.follow_requests;
CREATE POLICY "Follow requests visible to requester or target"
  ON public.follow_requests FOR SELECT
  USING (auth.uid() = requester_id OR auth.uid() = target_id);

DROP POLICY IF EXISTS "Users can create follow requests" ON public.follow_requests;
CREATE POLICY "Users can create follow requests"
  ON public.follow_requests FOR INSERT
  WITH CHECK (auth.uid() = requester_id AND NOT public.is_blocked_between(auth.uid(), target_id));

DROP POLICY IF EXISTS "Target can update follow request" ON public.follow_requests;
CREATE POLICY "Target can update follow request"
  ON public.follow_requests FOR UPDATE
  USING (auth.uid() = target_id);

DROP POLICY IF EXISTS "Requester or target can delete follow request" ON public.follow_requests;
CREATE POLICY "Requester or target can delete follow request"
  ON public.follow_requests FOR DELETE
  USING (auth.uid() = requester_id OR auth.uid() = target_id);

-- CLOSE FRIENDS & BLOCKED USERS
DROP POLICY IF EXISTS "Users manage own close friends" ON public.close_friends;
CREATE POLICY "Users manage own close friends"
  ON public.close_friends FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own blocked users" ON public.blocked_users;
CREATE POLICY "Users manage own blocked users"
  ON public.blocked_users FOR ALL
  USING (auth.uid() = blocker_id)
  WITH CHECK (auth.uid() = blocker_id);

-- POSTS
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
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users or admins can delete posts" ON public.posts;
CREATE POLICY "Users or admins can delete posts"
  ON public.posts FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- POST LIKES
DROP POLICY IF EXISTS "Post likes readable if post readable" ON public.post_likes;
CREATE POLICY "Post likes readable if post readable"
  ON public.post_likes FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND public.can_view_user_content(auth.uid(), p.user_id)));

DROP POLICY IF EXISTS "Users can like readable posts" ON public.post_likes;
CREATE POLICY "Users can like readable posts"
  ON public.post_likes FOR INSERT
  WITH CHECK (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND public.can_view_user_content(auth.uid(), p.user_id)));

DROP POLICY IF EXISTS "Users can unlike own likes" ON public.post_likes;
CREATE POLICY "Users can unlike own likes"
  ON public.post_likes FOR DELETE
  USING (auth.uid() = user_id);

-- COMMENTS & REPLIES
DROP POLICY IF EXISTS "Comments readable if post readable" ON public.comments;
CREATE POLICY "Comments readable if post readable"
  ON public.comments FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND public.can_view_user_content(auth.uid(), p.user_id)));

DROP POLICY IF EXISTS "Users can comment on readable posts" ON public.comments;
CREATE POLICY "Users can comment on readable posts"
  ON public.comments FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_id AND NOT p.comments_disabled AND public.can_view_user_content(auth.uid(), p.user_id)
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
      WHERE c.id = comment_id AND public.can_view_user_content(auth.uid(), p.user_id)
    )
  );

DROP POLICY IF EXISTS "Users can create comment replies" ON public.comment_replies;
CREATE POLICY "Users can create comment replies"
  ON public.comment_replies FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Reply owners or admins can delete replies" ON public.comment_replies;
CREATE POLICY "Reply owners or admins can delete replies"
  ON public.comment_replies FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- STORIES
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
        OR EXISTS (SELECT 1 FROM public.close_friends cf WHERE cf.user_id = stories.user_id AND cf.friend_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Users create own stories" ON public.stories;
CREATE POLICY "Users create own stories"
  ON public.stories FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins delete stories" ON public.stories;
CREATE POLICY "Users or admins delete stories"
  ON public.stories FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- STORY VIEWS
DROP POLICY IF EXISTS "Story owner and viewer see story views" ON public.story_views;
CREATE POLICY "Story owner and viewer see story views"
  ON public.story_views FOR SELECT
  USING (
    auth.uid() = viewer_id
    OR EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users record own story views and reactions" ON public.story_views;
CREATE POLICY "Users record own story views and reactions"
  ON public.story_views FOR INSERT
  WITH CHECK (auth.uid() = viewer_id);

DROP POLICY IF EXISTS "Users update own story reaction" ON public.story_views;
CREATE POLICY "Users update own story reaction"
  ON public.story_views FOR UPDATE
  USING (auth.uid() = viewer_id);

-- REELS
DROP POLICY IF EXISTS "Reels visible per privacy" ON public.reels;
CREATE POLICY "Reels visible per privacy"
  ON public.reels FOR SELECT
  USING (public.can_view_user_content(auth.uid(), user_id) OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users create own reels" ON public.reels;
CREATE POLICY "Users create own reels"
  ON public.reels FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins update/delete reels" ON public.reels;
CREATE POLICY "Users or admins update/delete reels"
  ON public.reels FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users or admins delete reels" ON public.reels;
CREATE POLICY "Users or admins delete reels"
  ON public.reels FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Reel likes visible" ON public.reel_likes;
CREATE POLICY "Reel likes visible"
  ON public.reel_likes FOR SELECT
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users manage own reel likes" ON public.reel_likes;
CREATE POLICY "Users manage own reel likes"
  ON public.reel_likes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users remove own reel likes" ON public.reel_likes;
CREATE POLICY "Users remove own reel likes"
  ON public.reel_likes FOR DELETE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Reel comments visible" ON public.reel_comments;
CREATE POLICY "Reel comments visible"
  ON public.reel_comments FOR SELECT
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users create reel comments" ON public.reel_comments;
CREATE POLICY "Users create reel comments"
  ON public.reel_comments FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users or admins delete reel comments" ON public.reel_comments;
CREATE POLICY "Users or admins delete reel comments"
  ON public.reel_comments FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- SAVED COLLECTIONS & POSTS
DROP POLICY IF EXISTS "Users manage own saved collections" ON public.saved_collections;
CREATE POLICY "Users manage own saved collections"
  ON public.saved_collections FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own saved posts" ON public.saved_posts;
CREATE POLICY "Users manage own saved posts"
  ON public.saved_posts FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- CONVERSATIONS & MESSAGES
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
  USING (public.is_conversation_member(id, auth.uid()));

DROP POLICY IF EXISTS "Members view conversation memberships" ON public.conversation_members;
CREATE POLICY "Members view conversation memberships"
  ON public.conversation_members FOR SELECT
  USING (public.is_conversation_member(conversation_id, auth.uid()));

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
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Members view messages" ON public.messages;
CREATE POLICY "Members view messages"
  ON public.messages FOR SELECT
  USING (public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Members send messages" ON public.messages;
CREATE POLICY "Members send messages"
  ON public.messages FOR INSERT
  WITH CHECK (auth.uid() = sender_id AND public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Senders or members update messages (delete/seen)" ON public.messages;
CREATE POLICY "Senders or members update messages (delete/seen)"
  ON public.messages FOR UPDATE
  USING (public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "Members view and manage message reactions" ON public.message_reactions;
CREATE POLICY "Members view and manage message reactions"
  ON public.message_reactions FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  )
  WITH CHECK (auth.uid() = user_id);

-- NOTIFICATIONS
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
  USING (auth.uid() = recipient_id);

-- CALLS & PARTICIPANTS (Security Definer helpers eliminate 42P17 circular RLS recursion)
DROP POLICY IF EXISTS "Call participants view calls" ON public.calls;
CREATE POLICY "Call participants view calls"
  ON public.calls FOR SELECT
  USING (
    auth.uid() = caller_id
    OR public.is_call_participant(id, auth.uid())
    OR (conversation_id IS NOT NULL AND public.is_conversation_member(conversation_id, auth.uid()))
  );

DROP POLICY IF EXISTS "Users start calls" ON public.calls;
CREATE POLICY "Users start calls"
  ON public.calls FOR INSERT
  WITH CHECK (auth.uid() = caller_id);

DROP POLICY IF EXISTS "Participants update call status" ON public.calls;
CREATE POLICY "Participants update call status"
  ON public.calls FOR UPDATE
  USING (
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
  USING (user_id = auth.uid());

-- REPORTS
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
  USING (public.is_admin(auth.uid()));

-- TABLE & FUNCTION PRIVILEGES (RLS still enforces row-level access)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT ON public.profiles TO anon;
GRANT SELECT ON public.posts TO anon;
GRANT SELECT ON public.reels TO anon;
GRANT SELECT ON public.comments TO anon;
GRANT SELECT ON public.comment_replies TO anon;
GRANT SELECT ON public.post_likes TO anon;
GRANT SELECT ON public.reel_likes TO anon;
GRANT SELECT ON public.reel_comments TO anon;
GRANT SELECT ON public.followers TO anon;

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
GRANT SELECT, INSERT, DELETE ON public.stories TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.story_views TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reels TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.reel_likes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.reel_comments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_collections TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.saved_posts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversation_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.calls TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.call_participants TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.reports TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_blocked_between(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_view_user_content(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_conversation_member(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_call_participant(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_call_caller(UUID, UUID) TO authenticated, service_role;
