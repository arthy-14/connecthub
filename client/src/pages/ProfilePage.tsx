import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Ban,
  Camera,
  Check,
  Edit3,
  Flag,
  Lock,
  MessageCircle,
  Phone,
  Share2,
  Star,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { SafeAvatar, SafeMediaImage } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { apiRequest, uploadMedia } from '../lib/api';
import type { Post, Profile, Reel } from '../types';

export function ProfilePage() {
  const { username } = useParams();
  const navigate = useNavigate();
  const { profile: myProfile, refreshProfile } = useAuth();
  const { startCall } = useCall();

  const targetUsername = username === 'me' || !username ? myProfile?.username : username;

  const [data, setData] = useState<{
    profile: Profile;
    stats: { followers: number; following: number; posts: number };
    relationship: {
      isOwnProfile: boolean;
      isFollowing: boolean;
      followRequestStatus: string | null;
      isCloseFriend: boolean;
      isBlocked: boolean;
      canViewContent: boolean;
    };
    posts: Post[];
    reels: Reel[];
  } | null>(null);

  const [followRequests, setFollowRequests] = useState<any[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ full_name: '', bio: '', website: '', is_private: false });
  const [followModal, setFollowModal] = useState<{
    title: string;
    users: Array<Profile & { is_followed_by_me?: boolean; follow_request_status?: string | null }>;
  } | null>(null);
  const [followModalBusyId, setFollowModalBusyId] = useState<string | null>(null);
  const [contentTab, setContentTab] = useState<'posts' | 'reels'>('posts');
  const [shareCopied, setShareCopied] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 2600);
  };

  const loadProfile = useCallback(async () => {
    if (!targetUsername) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<any>(`/api/profiles/${encodeURIComponent(targetUsername)}`);
      setData(res);
      setEditForm({
        full_name: res.profile.full_name || '',
        bio: res.profile.bio || '',
        website: res.profile.website || '',
        is_private: Boolean(res.profile.is_private),
      });
      if (res.relationship.isOwnProfile) {
        apiRequest<{ requests: any[] }>('/api/profiles/me/follow-requests')
          .then((reqRes) => setFollowRequests(reqRes.requests || []))
          .catch(() => setFollowRequests([]));
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load profile');
    } finally {
      setLoading(false);
    }
  }, [targetUsername]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const openFollowList = async (kind: 'followers' | 'following') => {
    if (!data) return;
    try {
      const res = await apiRequest<{
        users: Array<Profile & { is_followed_by_me?: boolean; follow_request_status?: string | null }>;
      }>(`/api/profiles/${data.profile.id}/${kind}`);
      setFollowModal({
        title: kind === 'followers' ? 'Followers' : 'Following',
        users: res.users || [],
      });
    } catch (err: any) {
      showNotice('err', err.message || `Could not load ${kind}`);
    }
  };

  const handleModalFollowToggle = async (
    target: Profile & { is_followed_by_me?: boolean; follow_request_status?: string | null }
  ) => {
    setFollowModalBusyId(target.id);
    try {
      const isActive = Boolean(target.is_followed_by_me) || target.follow_request_status === 'pending';
      const res = await apiRequest<{ status: string }>(`/api/profiles/${target.id}/follow`, {
        method: isActive ? 'DELETE' : 'POST',
      });
      setFollowModal((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) =>
                u.id === target.id
                  ? {
                      ...u,
                      is_followed_by_me: res.status === 'following',
                      follow_request_status: res.status === 'requested' ? 'pending' : null,
                    }
                  : u
              ),
            }
          : null
      );
      await loadProfile();
    } catch (err: any) {
      showNotice('err', err.message || 'Could not update follow status');
    } finally {
      setFollowModalBusyId(null);
    }
  };

  const handleFollowToggle = async () => {
    if (!data) return;
    try {
      const isActive = data.relationship.isFollowing || data.relationship.followRequestStatus === 'pending';
      await apiRequest(`/api/profiles/${data.profile.id}/follow`, { method: isActive ? 'DELETE' : 'POST' });
      await loadProfile();
    } catch (err: any) {
      showNotice('err', err.message || 'Action failed');
    }
  };

  const handleRespondRequest = async (requestId: string, action: 'accept' | 'reject') => {
    try {
      await apiRequest(`/api/profiles/follow-requests/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      await loadProfile();
    } catch (err: any) {
      showNotice('err', err.message || 'Failed to respond');
    }
  };

  const handleCloseFriendToggle = async () => {
    if (!data) return;
    try {
      await apiRequest(`/api/profiles/${data.profile.id}/close-friend`, {
        method: data.relationship.isCloseFriend ? 'DELETE' : 'POST',
      });
      await loadProfile();
      showNotice('ok', data.relationship.isCloseFriend ? 'Removed from Close Friends' : 'Added to Close Friends');
    } catch (err: any) {
      showNotice('err', err.message);
    }
  };

  const handleBlockToggle = async () => {
    if (!data) return;
    try {
      await apiRequest(`/api/profiles/${data.profile.id}/block`, {
        method: data.relationship.isBlocked ? 'DELETE' : 'POST',
      });
      await loadProfile();
      showNotice('ok', data.relationship.isBlocked ? 'User unblocked' : 'User blocked');
    } catch (err: any) {
      showNotice('err', err.message);
    }
  };

  const handleReportUser = async () => {
    if (!data) return;
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          target_type: 'user',
          target_id: data.profile.id,
          reason: 'Reported user profile',
        }),
      });
      showNotice('ok', 'User report submitted.');
    } catch (err: any) {
      showNotice('err', err.message || 'Report failed');
    }
  };

  const handleMessage = async () => {
    if (!data) return;
    try {
      const res = await apiRequest<{ conversationId: string }>('/api/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({ is_group: false, member_ids: [data.profile.id] }),
      });
      navigate(`/messages?c=${res.conversationId}`);
    } catch (err: any) {
      showNotice('err', err.message || 'Cannot start conversation');
    }
  };

  const handleUploadPhoto = async (bucket: 'avatars' | 'covers', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadMedia(bucket, file);
      await apiRequest('/api/profiles/me', {
        method: 'PATCH',
        body: JSON.stringify(bucket === 'avatars' ? { avatar_url: uploaded.url } : { cover_url: uploaded.url }),
      });
      await refreshProfile();
      await loadProfile();
      showNotice('ok', bucket === 'avatars' ? 'Profile picture updated' : 'Cover photo updated');
    } catch (err: any) {
      showNotice('err', err.message || 'Upload failed');
    }
  };

  const saveProfileEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ profile: Profile }>('/api/profiles/me', {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setData((prev) => (prev ? { ...prev, profile: res.profile } : prev));
      setEditOpen(false);
      await refreshProfile();
      await loadProfile();
      showNotice('ok', 'Profile updated successfully');
    } catch (err: any) {
      showNotice('err', err.message || 'Could not update profile');
    }
  };

  const shareProfile = async () => {
    await navigator.clipboard?.writeText(window.location.href);
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  };

  const inputCls =
    'w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100 focus:border-indigo-500 focus:outline-none';

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        {notice && (
          <div
            className={`p-3 rounded-xl text-sm font-medium border ${
              notice.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            {notice.text}
          </div>
        )}

        {error ? (
          <div className="p-8 rounded-2xl ch-glass text-center text-sm text-rose-600 dark:text-rose-400">{error}</div>
        ) : loading || !data ? (
          <div className="h-80 rounded-2xl ch-glass animate-pulse" />
        ) : (
          <>
            {/* Cover + Profile Header Card */}
            <div className="rounded-2xl ch-glass overflow-hidden">
              <div className="h-44 sm:h-52 relative ch-gradient-electric">
                {data.profile.cover_url && (
                  <img src={data.profile.cover_url} alt="Cover" className="w-full h-full object-cover" />
                )}
                {data.relationship.isOwnProfile && (
                  <label className="absolute right-4 bottom-4 px-3 py-1.5 rounded-lg bg-black/65 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5 hover:bg-black/80 transition">
                    <Camera className="w-3.5 h-3.5" /> Edit Cover
                    <input type="file" accept="image/*" onChange={(e) => handleUploadPhoto('covers', e)} className="hidden" />
                  </label>
                )}
              </div>

              <div className="px-6 pb-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 relative z-10">
                  <div className="flex items-end gap-4">
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-white dark:border-[#12151E] bg-slate-900 overflow-hidden flex items-center justify-center text-2xl font-bold text-white shadow">
                      <SafeAvatar
                        src={data.profile.avatar_url}
                        username={data.profile.username}
                        fallbackClassName="text-2xl font-bold text-white"
                      />
                      {data.relationship.isOwnProfile && (
                        <label className="absolute bottom-1 right-1 p-1.5 rounded-full bg-indigo-600 text-white cursor-pointer shadow">
                          <Camera className="w-3.5 h-3.5" />
                          <input type="file" accept="image/*" onChange={(e) => handleUploadPhoto('avatars', e)} className="hidden" />
                        </label>
                      )}
                    </div>
                    <div className="pb-1">
                      <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                        <span>@{data.profile.username}</span>
                        {data.profile.is_verified && (
                          <span className="px-1.5 py-0.5 rounded-full bg-sky-500 text-[10px] text-white font-bold">✓</span>
                        )}
                        {data.profile.is_private && <Lock className="w-4 h-4 text-slate-400" />}
                      </h1>
                      <p className="text-sm text-slate-500 dark:text-zinc-400">{data.profile.full_name}</p>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {data.relationship.isOwnProfile ? (
                      <button
                        onClick={() => setEditOpen(true)}
                        className="px-4 py-2 rounded-xl ch-glass font-semibold text-xs flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-zinc-800"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit Profile
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={handleFollowToggle}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                            data.relationship.isFollowing || data.relationship.followRequestStatus === 'pending'
                              ? 'ch-glass text-slate-800 dark:text-zinc-200'
                              : 'ch-btn-primary'
                          }`}
                        >
                          {data.relationship.isFollowing ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" /> Following
                            </>
                          ) : data.relationship.followRequestStatus === 'pending' ? (
                            'Requested'
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" /> Follow
                            </>
                          )}
                        </button>
                        <button
                          onClick={handleMessage}
                          className="px-4 py-2 rounded-xl ch-glass text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-zinc-800"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> Message
                        </button>
                        <button
                          onClick={() =>
                            startCall({
                              calleeIds: [data.profile.id],
                              callType: 'audio',
                              calleeNames: { [data.profile.id]: data.profile.username },
                            })
                          }
                          className="p-2 rounded-xl ch-glass hover:border-emerald-500"
                          title="Audio Call"
                        >
                          <Phone className="w-4 h-4 text-emerald-500" />
                        </button>
                        <button
                          onClick={() =>
                            startCall({
                              calleeIds: [data.profile.id],
                              callType: 'video',
                              calleeNames: { [data.profile.id]: data.profile.username },
                            })
                          }
                          className="p-2 rounded-xl ch-glass hover:border-indigo-500"
                          title="Video Call"
                        >
                          <Video className="w-4 h-4 text-indigo-500" />
                        </button>
                        <button
                          onClick={handleCloseFriendToggle}
                          className={`p-2 rounded-xl ch-glass ${data.relationship.isCloseFriend ? 'text-emerald-500' : 'text-slate-400'}`}
                          title="Toggle Close Friend"
                        >
                          <Star className="w-4 h-4" />
                        </button>
                        <button
                          onClick={handleBlockToggle}
                          className={`p-2 rounded-xl ch-glass ${data.relationship.isBlocked ? 'text-rose-500' : 'text-slate-400'}`}
                          title={data.relationship.isBlocked ? 'Unblock user' : 'Block user'}
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                        <button onClick={handleReportUser} className="p-2 rounded-xl ch-glass text-amber-500" title="Report User">
                          <Flag className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button onClick={shareProfile} className="p-2 rounded-xl ch-glass" title="Share Profile">
                      {shareCopied ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {data.profile.bio && <p className="mt-4 text-sm max-w-2xl text-slate-700 dark:text-zinc-300">{data.profile.bio}</p>}
                {data.profile.website && (
                  <a
                    href={data.profile.website.startsWith('http') ? data.profile.website : `https://${data.profile.website}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block mt-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {data.profile.website}
                  </a>
                )}

                <div className="flex gap-6 mt-5 pt-4 border-t border-slate-200 dark:border-zinc-800 text-sm">
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{data.stats.posts}</span>{' '}
                    <span className="text-slate-500 dark:text-zinc-400">Posts</span>
                  </div>
                  <button onClick={() => openFollowList('followers')} className="hover:underline text-left">
                    <span className="font-bold text-slate-900 dark:text-white">{data.stats.followers}</span>{' '}
                    <span className="text-slate-500 dark:text-zinc-400">Followers</span>
                  </button>
                  <button onClick={() => openFollowList('following')} className="hover:underline text-left">
                    <span className="font-bold text-slate-900 dark:text-white">{data.stats.following}</span>{' '}
                    <span className="text-slate-500 dark:text-zinc-400">Following</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Follow Requests Inbox (own profile) */}
            {data.relationship.isOwnProfile && followRequests.length > 0 && (
              <div className="p-5 rounded-2xl ch-glass space-y-3">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  Follow Requests ({followRequests.length})
                </h3>
                {followRequests.map((req) => (
                  <div key={req.id} className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold">@{req.requester?.username}</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleRespondRequest(req.id, 'accept')}
                        className="px-3.5 py-1.5 rounded-lg ch-btn-primary text-xs font-semibold"
                      >
                        Accept
                      </button>
                      <button
                        onClick={() => handleRespondRequest(req.id, 'reject')}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs font-semibold"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Posts & Reels Tabs */}
            {!data.relationship.canViewContent ? (
              <div className="p-12 rounded-2xl ch-glass text-center space-y-2">
                <Lock className="w-10 h-10 mx-auto text-slate-400" />
                <h3 className="font-bold text-lg text-slate-900 dark:text-white">This Account is Private</h3>
                <p className="text-sm text-slate-500 dark:text-zinc-400">Follow this user to view their posts and reels.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="inline-flex p-1 rounded-xl ch-glass">
                  <button
                    onClick={() => setContentTab('posts')}
                    className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition ${
                      contentTab === 'posts' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    Posts ({data.posts.length})
                  </button>
                  <button
                    onClick={() => setContentTab('reels')}
                    className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition ${
                      contentTab === 'reels' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    Reels ({data.reels.length})
                  </button>
                </div>

                {contentTab === 'posts' ? (
                  data.posts.length === 0 ? (
                    <div className="p-10 rounded-2xl ch-glass text-center text-sm text-slate-500 dark:text-zinc-400">
                      No posts yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                      {data.posts.map((post) => {
                        const first = post.media_urls?.[0];
                        return (
                          <div key={post.id} className="relative aspect-square rounded-xl overflow-hidden ch-glass group">
                            {first?.type === 'video' ? (
                              <video src={first.url} muted preload="metadata" className="w-full h-full object-cover" />
                            ) : (
                              <SafeMediaImage src={first?.url} alt={post.caption} className="w-full h-full object-cover" />
                            )}
                            <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-4 text-white text-sm font-semibold">
                              <span>♥ {post.likes_count}</span>
                              <span>💬 {post.comments_count}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : data.reels.length === 0 ? (
                  <div className="p-10 rounded-2xl ch-glass text-center text-sm text-slate-500 dark:text-zinc-400">
                    No reels yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                    {data.reels.map((reel) => (
                      <Link
                        key={reel.id}
                        to="/reels"
                        className="relative aspect-[9/14] rounded-xl overflow-hidden ch-glass group bg-black"
                      >
                        <video
                          src={reel.video_url}
                          poster={reel.thumbnail_url || undefined}
                          muted
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 to-transparent text-white text-xs">
                          <div className="line-clamp-1 font-semibold">{reel.caption}</div>
                          <div className="text-zinc-300 mt-0.5">
                            {reel.views_count} views • ♥ {reel.likes_count}
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Followers / Following Modal */}
      {followModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl ch-glass p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">{followModal.title}</h3>
              <button onClick={() => setFollowModal(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {followModal.users.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-zinc-400 text-center py-6">No users to show.</p>
              ) : (
                followModal.users.map((u) => {
                  const isSelf = u.id === myProfile?.id;
                  const isFollowing = Boolean(u.is_followed_by_me);
                  const isRequested = u.follow_request_status === 'pending';
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800/70 transition"
                    >
                      <Link
                        to={`/profile/${u.username}`}
                        onClick={() => setFollowModal(null)}
                        className="flex items-center gap-3 min-w-0 flex-1"
                      >
                        <div className="w-9 h-9 rounded-full bg-slate-800 text-white flex items-center justify-center text-xs font-bold overflow-hidden shrink-0">
                          <SafeAvatar src={u.avatar_url} username={u.username} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">@{u.username}</div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">{u.full_name}</div>
                        </div>
                      </Link>
                      {!isSelf && (
                        <button
                          type="button"
                          disabled={followModalBusyId === u.id}
                          onClick={() => handleModalFollowToggle(u)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition disabled:opacity-60 ${
                            isFollowing || isRequested
                              ? 'bg-slate-200 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200'
                              : 'ch-btn-primary'
                          }`}
                        >
                          {isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form onSubmit={saveProfileEdits} className="w-full max-w-md rounded-2xl ch-glass p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Edit Profile</h2>
            <input
              value={editForm.full_name}
              onChange={(e) => setEditForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder="Full Name"
              className={inputCls}
            />
            <textarea
              rows={3}
              value={editForm.bio}
              onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
              placeholder="Bio"
              className={inputCls}
            />
            <input
              value={editForm.website}
              onChange={(e) => setEditForm((f) => ({ ...f, website: e.target.value }))}
              placeholder="Website URL"
              className={inputCls}
            />
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">Private Account</span>
              <input
                type="checkbox"
                checked={editForm.is_private}
                onChange={(e) => setEditForm((f) => ({ ...f, is_private: e.target.checked }))}
                className="accent-indigo-600"
              />
            </label>
            <div className="flex gap-3 pt-2">
              <button type="submit" className="flex-1 py-2.5 rounded-xl ch-btn-primary font-semibold text-sm">
                Save Changes
              </button>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800 text-sm font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </AppLayout>
  );
}
