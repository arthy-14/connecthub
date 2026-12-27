export interface Profile {
  id: string;
  username: string;
  full_name: string;
  bio: string;
  avatar_url?: string;
  cover_url?: string;
  website?: string;
  interests: string[];
  is_private: boolean;
  is_verified: boolean;
  is_suspended: boolean;
  onboarding_completed: boolean;
  is_online: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface MediaItem {
  url: string;
  type: 'image' | 'video';
}

export interface CommentReply {
  id: string;
  comment_id: string;
  user_id: string;
  content: string;
  created_at: string;
  author?: Pick<Profile, 'id' | 'username' | 'avatar_url'>;
}

export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  created_at: string;
  author?: Pick<Profile, 'id' | 'username' | 'avatar_url' | 'is_verified'>;
  comment_replies?: CommentReply[];
}

export interface Post {
  id: string;
  user_id: string;
  caption: string;
  media_urls: MediaItem[];
  hashtags: string[];
  location?: string;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  views_count: number;
  comments_disabled: boolean;
  is_archived: boolean;
  created_at: string;
  author?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_verified'>;
  liked_by_me?: boolean;
  saved_by_me?: boolean;
  comments?: PostComment[];
}

export interface Story {
  id: string;
  user_id: string;
  media_url: string;
  media_type: 'image' | 'video';
  caption: string;
  close_friends_only: boolean;
  views_count: number;
  expires_at: string;
  created_at: string;
  viewed_by_me?: boolean;
  author?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_verified'>;
}

export interface StoryGroup {
  user: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_verified'>;
  hasUnviewed: boolean;
  hasCloseFriends: boolean;
  stories: Story[];
}

export interface ReelComment {
  id: string;
  reel_id: string;
  user_id: string;
  content: string;
  created_at: string;
  author?: Pick<Profile, 'id' | 'username' | 'avatar_url' | 'is_verified'>;
}

export interface Reel {
  id: string;
  user_id: string;
  video_url: string;
  thumbnail_url?: string;
  caption: string;
  audio_title: string;
  hashtags: string[];
  duration_seconds: number;
  views_count: number;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  created_at: string;
  author?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_verified'>;
  liked_by_me?: boolean;
  saved_by_me?: boolean;
  reel_comments?: ReelComment[];
}

export interface ConversationMember {
  user_id: string;
  role: 'admin' | 'member';
  last_read_at: string;
  profile: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_online' | 'last_seen_at' | 'is_verified'>;
}

export interface Conversation {
  id: string;
  is_group: boolean;
  name: string;
  avatar_url?: string;
  created_by: string;
  last_message_preview: string;
  last_message_at: string;
  unread_count: number;
  members: ConversationMember[];
}

export interface MessageReaction {
  id: string;
  user_id: string;
  emoji: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  message_type: 'text' | 'image' | 'video' | 'audio' | 'post_share' | 'reel_share' | 'system';
  content: string;
  media_url?: string;
  media_duration_seconds?: number;
  reply_to_id?: string | null;
  delivered_to: string[];
  seen_by: string[];
  is_deleted: boolean;
  created_at: string;
  sender?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_verified'>;
  reactions?: MessageReaction[];
}

export interface NotificationItem {
  id: string;
  recipient_id: string;
  actor_id?: string;
  type: string;
  entity_type?: string;
  entity_id?: string;
  message: string;
  is_read: boolean;
  created_at: string;
  actor?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url' | 'is_verified'>;
}

export interface CallRecord {
  id: string;
  conversation_id?: string;
  caller_id: string;
  call_type: 'audio' | 'video' | 'group_video';
  status: 'ringing' | 'connected' | 'ended' | 'rejected' | 'missed' | 'failed';
  started_at: string;
  connected_at?: string;
  ended_at?: string;
  duration_seconds: number;
  caller?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url'>;
  participants?: Array<{
    user_id: string;
    status: string;
    profile?: Pick<Profile, 'id' | 'username' | 'full_name' | 'avatar_url'>;
  }>;
}

export interface UserSettings {
  user_id: string;
  theme: 'dark' | 'light' | 'system';
  notify_likes: boolean;
  notify_comments: boolean;
  notify_follows: boolean;
  notify_messages: boolean;
  notify_story_reactions: boolean;
  notify_calls: boolean;
  allow_calls_from: 'everyone' | 'followers' | 'nobody';
  allow_messages_from: 'everyone' | 'followers';
  show_activity_status: boolean;
}
