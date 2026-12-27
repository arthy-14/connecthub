import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  History,
  Image as ImageIcon,
  MessageCirclePlus,
  Mic,
  Phone,
  Reply,
  Search,
  Send,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { SafeAvatar, SafeMediaImage } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { apiRequest, uploadMedia } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { CallRecord, ChatMessage, Conversation, Profile } from '../types';

const QUICK_EMOJIS = ['❤️', '😂', '🔥', '👍', '😮'];

export function MessagesPage() {
  const { user, profile } = useAuth();
  const { startCall } = useCall();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<'chats' | 'calls'>('chats');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string>(searchParams.get('c') || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [callsHistory, setCallsHistory] = useState<CallRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [msgText, setMsgText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [candidateUsers, setCandidateUsers] = useState<Profile[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [mobileShowThread, setMobileShowThread] = useState(Boolean(searchParams.get('c')));

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingChannelRef = useRef<any>(null);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedId) || null,
    [conversations, selectedId]
  );

  const loadConversations = useCallback(async () => {
    try {
      const q = searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : '';
      const res = await apiRequest<{ conversations: Conversation[] }>(`/api/chat/conversations${q}`);
      setConversations(res.conversations || []);
      if (!selectedId && res.conversations?.length) {
        setSelectedId(res.conversations[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load conversations');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedId]);

  const loadMessages = useCallback(async (convId: string) => {
    if (!convId) return;
    try {
      const res = await apiRequest<{ messages: ChatMessage[] }>(`/api/chat/conversations/${convId}/messages`);
      setMessages(res.messages || []);
      await apiRequest(`/api/chat/conversations/${convId}/seen`, { method: 'POST' }).catch(() => {});
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c)));
    } catch (err: any) {
      setError(err.message || 'Unable to load messages');
    }
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  // Global Supabase Realtime + WebSocket sync for unread counts and incoming chat messages
  useEffect(() => {
    const onWsEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.type === 'chat-event') {
        if (detail.conversationId && detail.conversationId === selectedId) {
          loadMessages(selectedId);
        }
        loadConversations();
      }
    };
    window.addEventListener('connecthub:ws-event', onWsEvent);

    if (!supabase || !user) {
      return () => {
        window.removeEventListener('connecthub:ws-event', onWsEvent);
      };
    }
    const inboxChannel = supabase
      .channel(`inbox-sync-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        loadConversations();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, () => {
        loadConversations();
      })
      .subscribe();

    return () => {
      window.removeEventListener('connecthub:ws-event', onWsEvent);
      supabase?.removeChannel(inboxChannel);
    };
  }, [user, selectedId, loadConversations, loadMessages]);

  useEffect(() => {
    if (tab === 'calls') {
      apiRequest<{ calls: CallRecord[] }>('/api/calls/history')
        .then((r) => setCallsHistory(r.calls || []))
        .catch((err: any) => setError(err.message || 'Unable to load call history'));
    }
  }, [tab]);

  useEffect(() => {
    if (!selectedId) return;
    loadMessages(selectedId);
    setSearchParams({ c: selectedId });

    if (!supabase) return;
    const msgChannel = supabase
      .channel(`conv-messages-${selectedId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${selectedId}` },
        () => {
          loadMessages(selectedId);
          loadConversations();
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, () => {
        loadMessages(selectedId);
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload?.userId && payload.userId !== user?.id) {
          const label = payload.username || 'User';
          setTypingUsers((prev) =>
            payload.isTyping ? [...new Set([...prev, label])] : prev.filter((u) => u !== label)
          );
        }
      })
      .subscribe();

    typingChannelRef.current = msgChannel;
    return () => {
      supabase?.removeChannel(msgChannel);
      typingChannelRef.current = null;
      setTypingUsers([]);
    };
  }, [selectedId, loadMessages, loadConversations, setSearchParams, user?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!newChatOpen) return;
    apiRequest<{ users: Profile[] }>(`/api/explore?q=${encodeURIComponent(userSearch)}`)
      .then((res) => setCandidateUsers(res.users || []))
      .catch(() => {});
  }, [newChatOpen, userSearch]);

  const emitTyping = (isTyping: boolean) => {
    if (!typingChannelRef.current || !user) return;
    typingChannelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: user.id, username: profile?.username || 'User', isTyping },
    });
  };

  const sendTextMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !msgText.trim()) return;
    const text = msgText.trim();
    setMsgText('');
    setError('');
    emitTyping(false);
    try {
      await apiRequest(`/api/chat/conversations/${selectedId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          message_type: 'text',
          content: text,
          reply_to_id: replyTo?.id || null,
        }),
      });
      setReplyTo(null);
      await loadMessages(selectedId);
      await loadConversations();
    } catch (err: any) {
      setError(err.message || 'Failed to send message');
    }
  };

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    setError('');
    try {
      const uploaded = await uploadMedia('chat-media', file);
      const type = file.type.startsWith('video/') ? 'video' : 'image';
      await apiRequest(`/api/chat/conversations/${selectedId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message_type: type, media_url: uploaded.url, content: '' }),
      });
      await loadMessages(selectedId);
    } catch (err: any) {
      setError(err.message || 'Failed to upload media');
    }
  };

  const toggleVoiceRecording = async () => {
    if (!selectedId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
          const uploaded = await uploadMedia('chat-media', file);
          await apiRequest(`/api/chat/conversations/${selectedId}/messages`, {
            method: 'POST',
            body: JSON.stringify({ message_type: 'audio', media_url: uploaded.url, content: '' }),
          });
          await loadMessages(selectedId);
        } catch (err: any) {
          setError(err.message || 'Failed to send voice note');
        }
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError('Microphone permission is required to record voice messages.');
    }
  };

  const reactToMessage = async (messageId: string, emoji: string) => {
    try {
      await apiRequest(`/api/chat/messages/${messageId}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      await loadMessages(selectedId);
    } catch (err: any) {
      setError(err.message || 'Failed to update reaction');
    }
  };

  const deleteMessage = async (messageId: string) => {
    try {
      await apiRequest(`/api/chat/messages/${messageId}`, { method: 'DELETE' });
      await loadMessages(selectedId);
    } catch (err: any) {
      setError(err.message || 'Failed to delete message');
    }
  };

  const startConversationCall = (callType: 'audio' | 'video' | 'group_video') => {
    if (!selectedConv) return;
    const otherMembers = selectedConv.members.filter((m) => m.user_id !== user?.id);
    if (otherMembers.length === 0) return;
    const calleeNames: Record<string, string> = {};
    otherMembers.forEach((m) => {
      calleeNames[m.user_id] = m.profile?.username || 'User';
    });
    startCall({
      conversationId: selectedConv.id,
      calleeIds: otherMembers.map((m) => m.user_id),
      callType: otherMembers.length > 1 && callType === 'video' ? 'group_video' : callType,
      calleeNames,
    });
  };

  const createConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMembers.length === 0) return;
    try {
      const isGroup = selectedMembers.length > 1 || Boolean(groupName.trim());
      const res = await apiRequest<{ conversationId: string }>('/api/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({
          is_group: isGroup,
          name: groupName.trim(),
          member_ids: selectedMembers,
        }),
      });
      setNewChatOpen(false);
      setGroupName('');
      setSelectedMembers([]);
      await loadConversations();
      setSelectedId(res.conversationId);
    } catch (err: any) {
      setError(err.message || 'Could not start conversation');
    }
  };

  const getConversationTitle = (conv: Conversation) => {
    if (conv.is_group) return conv.name || 'Group Chat';
    const other = conv.members.find((m) => m.user_id !== user?.id);
    return other ? `@${other.profile?.username}` : 'Direct Chat';
  };

  const getOtherMember = (conv: Conversation) => conv.members.find((m) => m.user_id !== user?.id)?.profile;

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto px-4 py-4 h-[calc(100vh-80px)] md:h-[calc(100vh-32px)] flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="inline-flex p-1 rounded-xl ch-glass">
            <button
              onClick={() => setTab('chats')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'chats' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              Messages
            </button>
            <button
              onClick={() => setTab('calls')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                tab === 'calls' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Call History
            </button>
          </div>

          <button
            onClick={() => setNewChatOpen(true)}
            className="px-4 py-2 rounded-xl ch-btn-primary text-xs font-semibold flex items-center gap-1.5"
          >
            <MessageCirclePlus className="w-4 h-4" /> New Chat / Group
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {tab === 'calls' ? (
          <div className="flex-1 rounded-2xl ch-glass p-6 overflow-y-auto space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Recent Audio &amp; Video Calls</h2>
            {callsHistory.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-zinc-400">No calls recorded yet.</p>
            ) : (
              callsHistory.map((c) => (
                <div
                  key={c.id}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-sm capitalize text-slate-900 dark:text-white">
                      {c.call_type.replace('_', ' ')} • {c.status}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Started by @{c.caller?.username} • {new Date(c.started_at).toLocaleString()}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{c.duration_seconds}s</span>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 grid md:grid-cols-12 gap-4 min-h-0">
            {/* Conversations Sidebar */}
            <div
              className={`md:col-span-4 rounded-2xl ch-glass p-3.5 flex flex-col min-h-0 ${
                mobileShowThread && selectedConv ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="relative mb-3">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5">
                {loading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 rounded-xl bg-slate-100 dark:bg-zinc-800 animate-pulse" />
                    ))}
                  </div>
                ) : conversations.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-8">
                    No conversations yet. Start a new chat!
                  </p>
                ) : (
                  conversations.map((conv) => {
                    const other = getOtherMember(conv);
                    const timeLabel = conv.last_message_at
                      ? new Date(conv.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : '';
                    return (
                      <button
                        key={conv.id}
                        onClick={() => {
                          setSelectedId(conv.id);
                          setMobileShowThread(true);
                        }}
                        className={`w-full p-3 rounded-xl text-left flex items-center justify-between gap-3 transition ${
                          selectedId === conv.id
                            ? 'bg-indigo-600 text-white'
                            : 'hover:bg-slate-100 dark:hover:bg-zinc-800/70 text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="relative w-10 h-10 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                            {conv.is_group ? (
                              <Users className="w-5 h-5" />
                            ) : (
                              <SafeAvatar src={other?.avatar_url} username={other?.username} />
                            )}
                            {!conv.is_group && other?.is_online && (
                              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#12151E]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm truncate">{getConversationTitle(conv)}</span>
                              {timeLabel && <span className="text-[10px] opacity-70 shrink-0">{timeLabel}</span>}
                            </div>
                            <div className="text-xs opacity-75 truncate">{conv.last_message_preview || 'No messages yet'}</div>
                          </div>
                        </div>
                        {conv.unread_count > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold shrink-0">
                            {conv.unread_count}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Active Chat Window */}
            <div
              className={`md:col-span-8 rounded-2xl ch-glass flex flex-col min-h-0 overflow-hidden ${
                mobileShowThread && selectedConv ? 'flex' : 'hidden md:flex'
              }`}
            >
              {!selectedConv ? (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-zinc-400">
                  Select a conversation or start a new chat.
                </div>
              ) : (
                <>
                  {/* Chat Header */}
                  <div className="p-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setMobileShowThread(false)}
                        className="md:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800"
                        aria-label="Back to conversations"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="relative w-10 h-10 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                        {selectedConv.is_group ? (
                          <Users className="w-5 h-5" />
                        ) : (
                          <SafeAvatar
                            src={getOtherMember(selectedConv)?.avatar_url}
                            username={getOtherMember(selectedConv)?.username}
                          />
                        )}
                        {!selectedConv.is_group && getOtherMember(selectedConv)?.is_online && (
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#12151E]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-base text-slate-900 dark:text-white truncate">
                          {getConversationTitle(selectedConv)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          {typingUsers.length > 0
                            ? `${typingUsers.join(', ')} typing...`
                            : selectedConv.is_group
                            ? `${selectedConv.members.length} members`
                            : getOtherMember(selectedConv)?.is_online
                            ? '● Online'
                            : 'Offline'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => startConversationCall('audio')}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 transition"
                        title="Audio Call"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => startConversationCall(selectedConv.is_group ? 'group_video' : 'video')}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 transition"
                        title={selectedConv.is_group ? 'Group Video Call' : 'Video Call'}
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Message Thread */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {messages.map((m) => {
                      const isMine = m.sender_id === user?.id;
                      const seenByOthers = (m.seen_by || []).some((id) => id !== m.sender_id);
                      return (
                        <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`max-w-[78%] rounded-2xl px-4 py-2.5 space-y-1.5 group relative ${
                              isMine
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {!isMine && selectedConv.is_group && (
                              <div className="text-[10px] font-bold text-indigo-500 dark:text-indigo-300">
                                @{m.sender?.username}
                              </div>
                            )}

                            {m.is_deleted ? (
                              <span className="italic text-xs opacity-75">Message deleted</span>
                            ) : m.message_type === 'image' && m.media_url ? (
                              <SafeMediaImage src={m.media_url} alt="Attachment" className="rounded-xl max-h-60 object-cover" />
                            ) : m.message_type === 'video' && m.media_url ? (
                              <video src={m.media_url} controls className="rounded-xl max-h-60" />
                            ) : m.message_type === 'audio' && m.media_url ? (
                              <audio src={m.media_url} controls className="max-w-full" />
                            ) : (
                              <p className="text-sm whitespace-pre-wrap">{m.content}</p>
                            )}

                            <div className="flex items-center justify-end gap-1.5 text-[10px] opacity-75">
                              <span>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              {isMine &&
                                (seenByOthers ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                ))}
                            </div>

                            {/* Hover Actions */}
                            {!m.is_deleted && (
                              <div className="hidden group-hover:flex items-center gap-1 mt-1 pt-1 border-t border-black/10 dark:border-white/15">
                                {QUICK_EMOJIS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    onClick={() => reactToMessage(m.id, emoji)}
                                    className="text-xs hover:scale-125 transition"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <button onClick={() => setReplyTo(m)} className="ml-1 p-1" title="Reply">
                                  <Reply className="w-3.5 h-3.5" />
                                </button>
                                {isMine && (
                                  <button onClick={() => deleteMessage(m.id)} className="p-1 text-rose-300" title="Delete">
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {m.reactions && m.reactions.length > 0 && (
                            <div className="flex gap-1 mt-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-xs">
                              {m.reactions.map((r) => (
                                <span key={r.id}>{r.emoji}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>

                  {replyTo && (
                    <div className="px-4 py-2 bg-slate-100 dark:bg-zinc-900 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                      <span className="truncate">Replying to: {replyTo.content || replyTo.message_type}</span>
                      <button onClick={() => setReplyTo(null)}>
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Message Composer */}
                  <form onSubmit={sendTextMessage} className="p-3 border-t border-slate-200 dark:border-zinc-800 flex items-center gap-2">
                    <label
                      className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer text-slate-600 dark:text-zinc-400"
                      title="Send Photo/Video"
                    >
                      <ImageIcon className="w-5 h-5" />
                      <input type="file" accept="image/*,video/*" onChange={handleAttachment} className="hidden" />
                    </label>

                    <button
                      type="button"
                      onClick={toggleVoiceRecording}
                      className={`p-2 rounded-xl transition ${
                        recording
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                      }`}
                      title={recording ? 'Stop & Send Voice Message' : 'Record Voice Message'}
                    >
                      {recording ? <Square className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>

                    <input
                      value={msgText}
                      onChange={(e) => {
                        setMsgText(e.target.value);
                        emitTyping(e.target.value.length > 0);
                      }}
                      placeholder="Write a message..."
                      className="flex-1 px-4 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm focus:outline-none focus:border-indigo-500"
                    />

                    <button type="submit" className="p-2.5 rounded-xl ch-btn-primary">
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form onSubmit={createConversation} className="w-full max-w-md rounded-2xl ch-glass p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">New Conversation</h2>
              <button type="button" onClick={() => setNewChatOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name (optional for 1:1 chat)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm"
            />
            <input
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users to add..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm"
            />
            <div className="max-h-52 overflow-y-auto space-y-1.5">
              {candidateUsers.map((u) => {
                const picked = selectedMembers.includes(u.id);
                return (
                  <button
                    type="button"
                    key={u.id}
                    onClick={() =>
                      setSelectedMembers((prev) => (picked ? prev.filter((id) => id !== u.id) : [...prev, u.id]))
                    }
                    className={`w-full px-3 py-2 rounded-xl text-left text-sm flex items-center justify-between ${
                      picked ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-zinc-900'
                    }`}
                  >
                    <span>@{u.username}</span>
                    {picked && <Check className="w-4 h-4" />}
                  </button>
                );
              })}
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl ch-btn-primary font-semibold text-sm">
              Start Chat ({selectedMembers.length} selected)
            </button>
          </form>
        </div>
      )}
    </AppLayout>
  );
}
