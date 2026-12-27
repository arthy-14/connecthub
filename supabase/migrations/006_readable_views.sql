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
