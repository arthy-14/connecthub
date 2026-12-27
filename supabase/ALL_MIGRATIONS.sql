-- ============================================================================
-- ConnectHub Migration 001: Core Schema, Tables, Foreign Keys, Constraints & Indexes
-- Run this in Supabase SQL Editor or via Supabase CLI migrations
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username CITEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 500),
  avatar_url TEXT,
  cover_url TEXT,
  website TEXT DEFAULT '',
  interests TEXT[] NOT NULL DEFAULT '{}',
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT username_format CHECK (username ~ '^[a-zA-Z0-9._]{3,30}$')
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_profiles_username ON public.profiles(username);
CREATE INDEX IF NOT EXISTS idx_profiles_online ON public.profiles(is_online, last_seen_at DESC);

-- ----------------------------------------------------------------------------
-- 2. ADMIN ROLES (Never writable by regular users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'moderator')),
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. USER SETTINGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light', 'system')),
  notify_likes BOOLEAN NOT NULL DEFAULT TRUE,
  notify_comments BOOLEAN NOT NULL DEFAULT TRUE,
  notify_follows BOOLEAN NOT NULL DEFAULT TRUE,
  notify_messages BOOLEAN NOT NULL DEFAULT TRUE,
  notify_story_reactions BOOLEAN NOT NULL DEFAULT TRUE,
  notify_calls BOOLEAN NOT NULL DEFAULT TRUE,
  allow_calls_from TEXT NOT NULL DEFAULT 'everyone' CHECK (allow_calls_from IN ('everyone', 'followers', 'nobody')),
  allow_messages_from TEXT NOT NULL DEFAULT 'everyone' CHECK (allow_messages_from IN ('everyone', 'followers')),
  show_activity_status BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. FOLLOWERS, FOLLOW REQUESTS, CLOSE FRIENDS & BLOCKED USERS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.followers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (follower_id, following_id),
  CONSTRAINT no_self_follow CHECK (follower_id <> following_id)
);

CREATE INDEX IF NOT EXISTS idx_followers_follower ON public.followers(follower_id);
CREATE INDEX IF NOT EXISTS idx_followers_following ON public.followers(following_id);

CREATE TABLE IF NOT EXISTS public.follow_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (requester_id, target_id),
  CONSTRAINT no_self_follow_request CHECK (requester_id <> target_id)
);

CREATE INDEX IF NOT EXISTS idx_follow_requests_target ON public.follow_requests(target_id, status);

CREATE TABLE IF NOT EXISTS public.close_friends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  friend_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, friend_id),
  CONSTRAINT no_self_close_friend CHECK (user_id <> friend_id)
);

CREATE INDEX IF NOT EXISTS idx_close_friends_user ON public.close_friends(user_id);

CREATE TABLE IF NOT EXISTS public.blocked_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (blocker_id, blocked_id),
  CONSTRAINT no_self_block CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_blocked_users_blocker ON public.blocked_users(blocker_id);
CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked ON public.blocked_users(blocked_id);

-- ----------------------------------------------------------------------------
-- 5. POSTS, LIKES, COMMENTS & COMMENT REPLIES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 2200),
  media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  location TEXT DEFAULT '',
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count INTEGER NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  shares_count INTEGER NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  views_count INTEGER NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  comments_disabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_posts_user_created ON public.posts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_created ON public.posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_trending ON public.posts(likes_count DESC, comments_count DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_hashtags ON public.posts USING GIN(hashtags);

CREATE TABLE IF NOT EXISTS public.post_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_post_likes_post ON public.post_likes(post_id);
CREATE INDEX IF NOT EXISTS idx_post_likes_user ON public.post_likes(user_id);

CREATE TABLE IF NOT EXISTS public.comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_comments_post_created ON public.comments(post_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.comment_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_comment_replies_comment ON public.comment_replies(comment_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 6. STORIES & STORY VIEWS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 300),
  close_friends_only BOOLEAN NOT NULL DEFAULT FALSE,
  views_count INTEGER NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stories_user_expires ON public.stories(user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_expires ON public.stories(expires_at);

CREATE TABLE IF NOT EXISTS public.story_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction TEXT DEFAULT NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (story_id, viewer_id)
);

CREATE INDEX IF NOT EXISTS idx_story_views_story ON public.story_views(story_id);

-- ----------------------------------------------------------------------------
-- 7. REELS, REEL LIKES & REEL COMMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_url TEXT NOT NULL,
  thumbnail_url TEXT DEFAULT '',
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 1000),
  audio_title TEXT NOT NULL DEFAULT 'Original Audio',
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  duration_seconds INTEGER DEFAULT 0 CHECK (duration_seconds >= 0),
  views_count INTEGER NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count INTEGER NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  shares_count INTEGER NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reels_created ON public.reels(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reels_popular ON public.reels(views_count DESC, likes_count DESC);
CREATE INDEX IF NOT EXISTS idx_reels_hashtags ON public.reels USING GIN(hashtags);

CREATE TABLE IF NOT EXISTS public.reel_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (reel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_reel_likes_reel ON public.reel_likes(reel_id);

CREATE TABLE IF NOT EXISTS public.reel_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reel_comments_reel ON public.reel_comments(reel_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 8. SAVED COLLECTIONS & SAVED POSTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.saved_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 60),
  cover_url TEXT DEFAULT '',
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS public.saved_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id UUID REFERENCES public.posts(id) ON DELETE CASCADE,
  reel_id UUID REFERENCES public.reels(id) ON DELETE CASCADE,
  collection_id UUID REFERENCES public.saved_collections(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT saved_target_present CHECK (
    (post_id IS NOT NULL AND reel_id IS NULL) OR (post_id IS NULL AND reel_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_posts_user_post ON public.saved_posts(user_id, post_id) WHERE post_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_posts_user_reel ON public.saved_posts(user_id, reel_id) WHERE reel_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 9. CONVERSATIONS, MEMBERS, MESSAGES & REACTIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  name TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_message_preview TEXT DEFAULT '',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_last_msg ON public.conversations(last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.conversation_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_members_user ON public.conversation_members(user_id);
CREATE INDEX IF NOT EXISTS idx_conv_members_conv ON public.conversation_members(conversation_id);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (
    message_type IN ('text', 'image', 'video', 'audio', 'post_share', 'reel_share', 'system')
  ),
  content TEXT NOT NULL DEFAULT '',
  media_url TEXT DEFAULT '',
  media_duration_seconds INTEGER DEFAULT 0,
  reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  delivered_to UUID[] NOT NULL DEFAULT '{}',
  seen_by UUID[] NOT NULL DEFAULT '{}',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages(conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.message_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, user_id, emoji)
);

-- ----------------------------------------------------------------------------
-- 10. NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (
    type IN (
      'like', 'comment', 'reply', 'follow', 'follow_request', 'follow_accept',
      'message', 'story_reaction', 'call', 'reel_like', 'reel_comment', 'system'
    )
  ),
  entity_type TEXT DEFAULT '',
  entity_id UUID,
  message TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(recipient_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. WEBRTC CALLS & PARTICIPANTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  caller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video', 'group_video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (
    status IN ('ringing', 'connected', 'ended', 'rejected', 'missed', 'failed')
  ),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  connected_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calls_caller ON public.calls(caller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_conversation ON public.calls(conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.call_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id UUID NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'joined', 'left', 'declined')),
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  UNIQUE (call_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_call_participants_user ON public.call_participants(user_id, call_id);

-- ----------------------------------------------------------------------------
-- 12. MODERATION REPORTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'reel', 'user', 'comment', 'message', 'story')),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0 AND char_length(reason) <= 120),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'dismissed')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports(status, created_at DESC);

-- Enable Realtime on interactive tables (idempotent)
DO $$
DECLARE
  tbl TEXT;
  tbls TEXT[] := ARRAY[
    'messages',
    'message_reactions',
    'notifications',
    'calls',
    'call_participants',
    'profiles',
    'post_likes',
    'comments'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;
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
-- ============================================================================
-- ConnectHub Migration 003: Supabase Storage Buckets & Policies
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('covers', 'covers', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('posts', 'posts', true, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']),
  ('stories', 'stories', true, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']),
  ('reels', 'reels', true, 52428800, ARRAY['video/mp4', 'video/webm', 'image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read for public social media buckets
DROP POLICY IF EXISTS "Public social media readable" ON storage.objects;
CREATE POLICY "Public social media readable"
  ON storage.objects FOR SELECT
  USING (bucket_id IN ('avatars', 'covers', 'posts', 'stories', 'reels'));

-- Authenticated users can upload into their own <uid>/ folder
DROP POLICY IF EXISTS "Authenticated users upload own social media" ON storage.objects;
CREATE POLICY "Authenticated users upload own social media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND bucket_id IN ('avatars', 'covers', 'posts', 'stories', 'reels')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users can delete their own uploaded objects
DROP POLICY IF EXISTS "Users manage own uploaded social media" ON storage.objects;
CREATE POLICY "Users manage own uploaded social media"
  ON storage.objects FOR DELETE
  USING (
    auth.role() = 'authenticated'
    AND bucket_id IN ('avatars', 'covers', 'posts', 'stories', 'reels', 'chat-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Private chat media: authenticated upload into own folder, readable by authenticated users via signed URLs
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
-- ============================================================================
-- ConnectHub Migration 004: Database Triggers, Counters & Security Guards
-- ============================================================================

-- 1. Automatic updated_at timestamp trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_settings_updated_at ON public.user_settings;
CREATE TRIGGER trg_user_settings_updated_at BEFORE UPDATE ON public.user_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_posts_updated_at ON public.posts;
CREATE TRIGGER trg_posts_updated_at BEFORE UPDATE ON public.posts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_comments_updated_at ON public.comments;
CREATE TRIGGER trg_comments_updated_at BEFORE UPDATE ON public.comments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reels_updated_at ON public.reels;
CREATE TRIGGER trg_reels_updated_at BEFORE UPDATE ON public.reels FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_messages_updated_at ON public.messages;
CREATE TRIGGER trg_messages_updated_at BEFORE UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reports_updated_at ON public.reports;
CREATE TRIGGER trg_reports_updated_at BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Security guard: prevent non-admins from elevating is_verified or clearing is_suspended
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.is_verified IS DISTINCT FROM OLD.is_verified OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended) THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin(auth.uid()) THEN
      RAISE EXCEPTION 'Only administrators may modify verification or suspension status';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();

-- 3. Auto-create profile and user_settings on auth.users signup (handles username collisions safely)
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
  raw_username := COALESCE(NEW.raw_user_meta_data->>'username', split_part(COALESCE(NEW.email, ''), '@', 1));
  clean_username := regexp_replace(lower(raw_username), '[^a-z0-9._]', '', 'g');
  IF char_length(clean_username) < 3 THEN
    clean_username := 'user_' || substr(replace(NEW.id::text, '-', ''), 1, 8);
  END IF;

  final_username := left(clean_username, 30);
  IF EXISTS (SELECT 1 FROM public.profiles WHERE username = final_username AND id <> NEW.id) THEN
    final_username := left(clean_username, 21) || '_' || substr(replace(NEW.id::text, '-', ''), 1, 8);
  END IF;

  INSERT INTO public.profiles (id, username, full_name, email, avatar_url)
  VALUES (
    NEW.id,
    final_username,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', '')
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

-- Backfill profiles from existing capitalized "Profiles" table if present (non-destructive)
DO $$
BEGIN
  IF to_regclass('public."Profiles"') IS NOT NULL THEN
    INSERT INTO public.profiles (id, username, full_name, avatar_url, bio, created_at)
    SELECT id, username, COALESCE(full_name, ''), avatar_url, COALESCE(bio, ''), COALESCE(created_at, NOW())
    FROM public."Profiles"
    WHERE id IN (SELECT id FROM auth.users)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- Backfill profiles for any pre-existing auth.users accounts safely without deleting anything
INSERT INTO public.profiles (id, username, full_name, email, avatar_url)
SELECT
  u.id,
  CASE
    WHEN char_length(regexp_replace(lower(COALESCE(u.raw_user_meta_data->>'username', split_part(COALESCE(u.email, ''), '@', 1))), '[^a-z0-9._]', '', 'g')) >= 3
      THEN left(regexp_replace(lower(COALESCE(u.raw_user_meta_data->>'username', split_part(COALESCE(u.email, ''), '@', 1))), '[^a-z0-9._]', '', 'g'), 21) || '_' || substr(replace(u.id::text, '-', ''), 1, 6)
    ELSE 'user_' || substr(replace(u.id::text, '-', ''), 1, 8)
  END,
  COALESCE(u.raw_user_meta_data->>'full_name', ''),
  COALESCE(u.email, ''),
  COALESCE(u.raw_user_meta_data->>'avatar_url', '')
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT DO NOTHING;

INSERT INTO public.user_settings (user_id)
SELECT p.id FROM public.profiles p
WHERE NOT EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id = p.id)
ON CONFLICT (user_id) DO NOTHING;

-- 4. Maintain post_likes counter
CREATE OR REPLACE FUNCTION public.sync_post_likes_count()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET likes_count = likes_count + 1 WHERE id = NEW.post_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.posts SET likes_count = GREATEST(0, likes_count - 1) WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_likes_count ON public.post_likes;
CREATE TRIGGER trg_post_likes_count AFTER INSERT OR DELETE ON public.post_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_post_likes_count();

-- 5. Maintain comments counter on posts
CREATE OR REPLACE FUNCTION public.sync_post_comments_count()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET comments_count = comments_count + 1 WHERE id = NEW.post_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.posts SET comments_count = GREATEST(0, comments_count - 1) WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_comments_count ON public.comments;
CREATE TRIGGER trg_post_comments_count AFTER INSERT OR DELETE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.sync_post_comments_count();

-- 6. Maintain reel_likes and reel_comments counters
CREATE OR REPLACE FUNCTION public.sync_reel_likes_count()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.reels SET likes_count = likes_count + 1 WHERE id = NEW.reel_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.reels SET likes_count = GREATEST(0, likes_count - 1) WHERE id = OLD.reel_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reel_likes_count ON public.reel_likes;
CREATE TRIGGER trg_reel_likes_count AFTER INSERT OR DELETE ON public.reel_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_reel_likes_count();

CREATE OR REPLACE FUNCTION public.sync_reel_comments_count()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.reels SET comments_count = comments_count + 1 WHERE id = NEW.reel_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.reels SET comments_count = GREATEST(0, comments_count - 1) WHERE id = OLD.reel_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reel_comments_count ON public.reel_comments;
CREATE TRIGGER trg_reel_comments_count AFTER INSERT OR DELETE ON public.reel_comments
  FOR EACH ROW EXECUTE FUNCTION public.sync_reel_comments_count();

-- 7. Maintain story views counter
CREATE OR REPLACE FUNCTION public.sync_story_views_count()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.stories SET views_count = views_count + 1 WHERE id = NEW.story_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_story_views_count ON public.story_views;
CREATE TRIGGER trg_story_views_count AFTER INSERT ON public.story_views
  FOR EACH ROW EXECUTE FUNCTION public.sync_story_views_count();

-- 8. Update conversation last_message_at and preview on new message
CREATE OR REPLACE FUNCTION public.sync_conversation_last_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  preview TEXT;
BEGIN
  preview := CASE
    WHEN NEW.is_deleted THEN 'Message deleted'
    WHEN NEW.message_type = 'image' THEN '📷 Photo'
    WHEN NEW.message_type = 'video' THEN '🎥 Video'
    WHEN NEW.message_type = 'audio' THEN '🎤 Voice message'
    ELSE left(NEW.content, 120)
  END;

  UPDATE public.conversations
  SET last_message_at = NEW.created_at,
      last_message_preview = preview
  WHERE id = NEW.conversation_id;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_conversation_last_message ON public.messages;
CREATE TRIGGER trg_conversation_last_message AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.sync_conversation_last_message();

-- 9. Ensure Supabase Realtime publication includes interactive tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'messages',
    'message_reactions',
    'conversations',
    'conversation_members',
    'notifications',
    'posts',
    'stories',
    'followers'
  ]
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
      WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
END $$;
-- ============================================================================
-- ConnectHub Migration 005: Ensure public.saved_collection / saved_collections
-- compatibility without duplicating base tables or disabling RLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.saved_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 60),
  cover_url TEXT DEFAULT '',
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

ALTER TABLE public.saved_collections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own saved collections" ON public.saved_collections;
CREATE POLICY "Users manage own saved collections"
  ON public.saved_collections FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- If existing code or queries reference singular public.saved_collection and no base table
-- with that name exists yet, expose a RLS-enforcing (security_invoker) updatable view.
DO $$
BEGIN
  IF to_regclass('public.saved_collection') IS NULL THEN
    EXECUTE 'CREATE VIEW public.saved_collection WITH (security_invoker = true) AS SELECT * FROM public.saved_collections';
  END IF;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
-- ============================================================================
-- ConnectHub Migration 006: Human-Readable SQL Views (UUID FKs Preserved + RLS Enforced)
-- Every view uses security_invoker = true so Postgres RLS policies still apply!
-- ============================================================================

-- 1. Readable Posts View
CREATE OR REPLACE VIEW public.v_posts WITH (security_invoker = true) AS
SELECT
  p.id,
  p.user_id,
  pr.username AS author_username,
  pr.full_name AS author_full_name,
  p.caption,
  p.media_urls,
  p.hashtags,
  p.location,
  p.likes_count,
  p.comments_count,
  p.shares_count,
  p.views_count,
  p.comments_disabled,
  p.is_archived,
  p.created_at,
  p.updated_at
FROM public.posts p
LEFT JOIN public.profiles pr ON pr.id = p.user_id;

-- 2. Readable Post Likes View
CREATE OR REPLACE VIEW public.v_post_likes WITH (security_invoker = true) AS
SELECT
  pl.id,
  pl.post_id,
  pl.user_id,
  liker.username AS liked_by_username,
  author.username AS post_author_username,
  left(COALESCE(p.caption, ''), 120) AS post_caption,
  pl.created_at
FROM public.post_likes pl
LEFT JOIN public.profiles liker ON liker.id = pl.user_id
LEFT JOIN public.posts p ON p.id = pl.post_id
LEFT JOIN public.profiles author ON author.id = p.user_id;

-- 3. Readable Comments View
CREATE OR REPLACE VIEW public.v_comments WITH (security_invoker = true) AS
SELECT
  c.id,
  c.post_id,
  c.user_id,
  commenter.username AS commenter_username,
  author.username AS post_author_username,
  left(COALESCE(p.caption, ''), 100) AS post_caption,
  c.content,
  c.created_at,
  c.updated_at
FROM public.comments c
LEFT JOIN public.profiles commenter ON commenter.id = c.user_id
LEFT JOIN public.posts p ON p.id = c.post_id
LEFT JOIN public.profiles author ON author.id = p.user_id;

-- 4. Readable Comment Replies View
CREATE OR REPLACE VIEW public.v_comment_replies WITH (security_invoker = true) AS
SELECT
  cr.id,
  cr.comment_id,
  c.post_id,
  cr.user_id,
  replier.username AS replier_username,
  commenter.username AS parent_commenter_username,
  left(COALESCE(c.content, ''), 100) AS parent_comment_text,
  cr.content AS reply_content,
  cr.created_at,
  cr.updated_at
FROM public.comment_replies cr
LEFT JOIN public.profiles replier ON replier.id = cr.user_id
LEFT JOIN public.comments c ON c.id = cr.comment_id
LEFT JOIN public.profiles commenter ON commenter.id = c.user_id;

-- 5. Readable Followers View
CREATE OR REPLACE VIEW public.v_followers WITH (security_invoker = true) AS
SELECT
  f.id,
  f.follower_id,
  follower_p.username AS follower_username,
  follower_p.full_name AS follower_full_name,
  f.following_id,
  following_p.username AS following_username,
  following_p.full_name AS following_full_name,
  f.created_at
FROM public.followers f
LEFT JOIN public.profiles follower_p ON follower_p.id = f.follower_id
LEFT JOIN public.profiles following_p ON following_p.id = f.following_id;

-- 6. Readable Follow Requests View
CREATE OR REPLACE VIEW public.v_follow_requests WITH (security_invoker = true) AS
SELECT
  fr.id,
  fr.requester_id,
  req_p.username AS requester_username,
  fr.target_id,
  tgt_p.username AS target_username,
  fr.status,
  fr.created_at,
  fr.updated_at
FROM public.follow_requests fr
LEFT JOIN public.profiles req_p ON req_p.id = fr.requester_id
LEFT JOIN public.profiles tgt_p ON tgt_p.id = fr.target_id;

-- 7. Readable Stories View
CREATE OR REPLACE VIEW public.v_stories WITH (security_invoker = true) AS
SELECT
  s.id,
  s.user_id,
  pr.username AS author_username,
  s.media_url,
  s.media_type,
  s.caption,
  s.close_friends_only,
  s.views_count,
  s.expires_at,
  (s.expires_at <= NOW()) AS is_expired,
  s.created_at
FROM public.stories s
LEFT JOIN public.profiles pr ON pr.id = s.user_id;

-- 8. Readable Reels View
CREATE OR REPLACE VIEW public.v_reels WITH (security_invoker = true) AS
SELECT
  r.id,
  r.user_id,
  pr.username AS creator_username,
  r.video_url,
  r.thumbnail_url,
  r.caption,
  r.audio_title,
  r.hashtags,
  r.views_count,
  r.likes_count,
  r.comments_count,
  r.shares_count,
  r.created_at,
  r.updated_at
FROM public.reels r
LEFT JOIN public.profiles pr ON pr.id = r.user_id;

-- 9. Readable Messages View
CREATE OR REPLACE VIEW public.v_messages WITH (security_invoker = true) AS
SELECT
  m.id,
  m.conversation_id,
  c.is_group,
  c.name AS conversation_name,
  m.sender_id,
  sender_p.username AS sender_username,
  m.message_type,
  m.content,
  m.media_url,
  m.media_duration_seconds,
  m.reply_to_id,
  m.is_deleted,
  m.created_at
FROM public.messages m
LEFT JOIN public.profiles sender_p ON sender_p.id = m.sender_id
LEFT JOIN public.conversations c ON c.id = m.conversation_id;

-- 10. Readable Saved Posts & Collections View
CREATE OR REPLACE VIEW public.v_saved_posts WITH (security_invoker = true) AS
SELECT
  sp.id,
  sp.user_id,
  saver.username AS saved_by_username,
  sp.collection_id,
  sc.name AS collection_name,
  sp.post_id,
  left(COALESCE(p.caption, ''), 120) AS post_caption,
  sp.reel_id,
  left(COALESCE(r.caption, ''), 120) AS reel_caption,
  sp.created_at
FROM public.saved_posts sp
LEFT JOIN public.profiles saver ON saver.id = sp.user_id
LEFT JOIN public.saved_collections sc ON sc.id = sp.collection_id
LEFT JOIN public.posts p ON p.id = sp.post_id
LEFT JOIN public.reels r ON r.id = sp.reel_id;

-- 11. Readable Notifications View
CREATE OR REPLACE VIEW public.v_notifications WITH (security_invoker = true) AS
SELECT
  n.id,
  n.recipient_id,
  rec_p.username AS recipient_username,
  n.actor_id,
  act_p.username AS actor_username,
  n.type,
  n.entity_type,
  n.entity_id,
  n.message,
  n.is_read,
  n.created_at
FROM public.notifications n
LEFT JOIN public.profiles rec_p ON rec_p.id = n.recipient_id
LEFT JOIN public.profiles act_p ON act_p.id = n.actor_id;

-- 12. Readable Calls View
CREATE OR REPLACE VIEW public.v_calls WITH (security_invoker = true) AS
SELECT
  cl.id,
  cl.conversation_id,
  cl.caller_id,
  caller_p.username AS caller_username,
  cl.call_type,
  cl.status,
  cl.duration_seconds,
  cl.started_at,
  cl.connected_at,
  cl.ended_at,
  cl.created_at
FROM public.calls cl
LEFT JOIN public.profiles caller_p ON caller_p.id = cl.caller_id;

GRANT SELECT ON
  public.v_posts,
  public.v_post_likes,
  public.v_comments,
  public.v_comment_replies,
  public.v_followers,
  public.v_follow_requests,
  public.v_stories,
  public.v_reels,
  public.v_messages,
  public.v_saved_posts,
  public.v_notifications,
  public.v_calls
TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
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
