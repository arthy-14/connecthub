import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';

export type CallType = 'audio' | 'video' | 'group_video';
export type CallUiStatus = 'idle' | 'calling' | 'incoming' | 'connecting' | 'connected' | 'failed' | 'ended';

export interface RemotePeerStream {
  userId: string;
  username?: string;
  stream: MediaStream;
}

interface IncomingCallPayload {
  callId: string;
  fromUserId: string;
  fromUsername: string;
  fromAvatar?: string;
  callType: CallType;
}

interface CallContextValue {
  callId: string | null;
  callType: CallType;
  status: CallUiStatus;
  errorMessage: string | null;
  localStream: MediaStream | null;
  remotePeers: RemotePeerStream[];
  incomingCall: IncomingCallPayload | null;
  micEnabled: boolean;
  camEnabled: boolean;
  speakerEnabled: boolean;
  durationSeconds: number;
  startCall: (opts: {
    calleeIds: string[];
    callType: CallType;
    conversationId?: string | null;
    calleeNames?: Record<string, string>;
  }) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMic: () => void;
  toggleCam: () => void;
  toggleSpeaker: () => void;
}

const CallContext = createContext<CallContextValue>({} as CallContextValue);

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user, session, profile } = useAuth();
  const [callId, setCallId] = useState<string | null>(null);
  const [callType, setCallType] = useState<CallType>('video');
  const [status, setStatus] = useState<CallUiStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerStream[]>([]);
  const [incomingCall, setIncomingCall] = useState<IncomingCallPayload | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [durationSeconds, setDurationSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const invitedPeersRef = useRef<Set<string>>(new Set());
  const localStreamRef = useRef<MediaStream | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const callIdRef = useRef<string | null>(null);
  const peerNamesRef = useRef<Record<string, string>>({});

  useEffect(() => {
    callIdRef.current = callId;
  }, [callId]);

  useEffect(() => {
    if (status !== 'connected') {
      setDurationSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setDurationSeconds((d) => d + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  const cleanupCallResources = useCallback(() => {
    peersRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // ignore
      }
    });
    peersRef.current.clear();
    invitedPeersRef.current.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setRemotePeers([]);
    setIncomingCall(null);
    setMicEnabled(true);
    setCamEnabled(true);
  }, []);

  const sendSignal = useCallback(
    async (targetUserId: string, type: string, cid: string, payload?: any) => {
      const msg = { targetUserId, callId: cid, type, payload };
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(msg));
        return;
      }
      if (supabase && user) {
        const channel = supabase.channel(`webrtc-user-${targetUserId}`);
        await channel.subscribe();
        await channel.send({
          type: 'broadcast',
          event: 'signal',
          payload: { ...msg, fromUserId: user.id },
        });
        supabase.removeChannel(channel);
      }
    },
    [user]
  );

  const createPeerConnection = useCallback(
    (remoteUserId: string, cid: string, stream: MediaStream) => {
      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(remoteUserId, 'webrtc-ice', cid, event.candidate.toJSON());
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (!remoteStream) return;
        setRemotePeers((prev) => {
          const filtered = prev.filter((p) => p.userId !== remoteUserId);
          return [...filtered, { userId: remoteUserId, username: peerNamesRef.current[remoteUserId], stream: remoteStream }];
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStatus('connected');
          apiRequest(`/api/calls/${cid}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'connected' }),
          }).catch(() => {});
        } else if (pc.connectionState === 'failed') {
          setErrorMessage('WebRTC peer connection failed. Verify network or TURN configuration.');
          setStatus('failed');
          apiRequest(`/api/calls/${cid}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'failed' }),
          }).catch(() => {});
        } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
          setRemotePeers((prev) => prev.filter((p) => p.userId !== remoteUserId));
        }
      };

      peersRef.current.set(remoteUserId, pc);
      return pc;
    },
    [sendSignal]
  );

  const handleSignalMessage = useCallback(
    async (data: any) => {
      const { type, callId: cid, fromUserId, payload } = data || {};
      if (!type || !fromUserId) return;

      if (type === 'call-invite') {
        if (callIdRef.current) {
          sendSignal(fromUserId, 'call-reject', cid, { reason: 'busy' });
          return;
        }
        peerNamesRef.current[fromUserId] = payload?.fromUsername || 'User';
        invitedPeersRef.current.add(fromUserId);
        setIncomingCall({
          callId: cid,
          fromUserId,
          fromUsername: payload?.fromUsername || 'User',
          fromAvatar: payload?.fromAvatar,
          callType: payload?.callType || 'video',
        });
        setCallId(cid);
        setCallType(payload?.callType || 'video');
        setStatus('incoming');
        return;
      }

      if (type === 'call-accept') {
        const stream = localStreamRef.current;
        if (!stream || !cid) return;
        setStatus('connecting');
        const pc = createPeerConnection(fromUserId, cid, stream);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendSignal(fromUserId, 'webrtc-offer', cid, offer);
        return;
      }

      if (type === 'webrtc-offer') {
        const stream = localStreamRef.current;
        if (!stream || !cid) return;
        setStatus('connecting');
        const pc = peersRef.current.get(fromUserId) || createPeerConnection(fromUserId, cid, stream);
        await pc.setRemoteDescription(new RTCSessionDescription(payload));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendSignal(fromUserId, 'webrtc-answer', cid, answer);
        return;
      }

      if (type === 'webrtc-answer') {
        const pc = peersRef.current.get(fromUserId);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(payload));
        }
        return;
      }

      if (type === 'webrtc-ice') {
        const pc = peersRef.current.get(fromUserId);
        if (pc && payload) {
          await pc.addIceCandidate(new RTCIceCandidate(payload)).catch(() => {});
        }
        return;
      }

      if (type === 'call-reject') {
        setErrorMessage('Call was declined.');
        setStatus('ended');
        cleanupCallResources();
        setCallId(null);
        return;
      }

      if (type === 'call-end') {
        cleanupCallResources();
        setStatus('idle');
        setCallId(null);
        return;
      }

      if (type === 'peer-offline') {
        setErrorMessage('Recipient is currently offline or unreachable for live signaling.');
        setStatus('failed');
        if (cid) {
          apiRequest(`/api/calls/${cid}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'missed' }),
          }).catch(() => {});
        }
        cleanupCallResources();
      }
    },
    [cleanupCallResources, createPeerConnection, sendSignal]
  );

  // Maintain WebSocket + Supabase Realtime signaling listener while logged in
  useEffect(() => {
    if (!user || !session?.access_token) return;

    const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '');
    const isLocalhostUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawApiUrl);
    const apiOrigin = !rawApiUrl || isLocalhostUrl ? window.location.origin : rawApiUrl;
    const wsUrl = apiOrigin.replace(/^http/, 'ws') + `/ws/signaling?token=${encodeURIComponent(session.access_token)}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data?.type === 'chat-event' || data?.type === 'notification-event') {
          window.dispatchEvent(new CustomEvent('connecthub:ws-event', { detail: data }));
          return;
        }
        handleSignalMessage(data);
      } catch {
        // ignore
      }
    };

    let rtChannel: any = null;
    if (supabase) {
      rtChannel = supabase
        .channel(`webrtc-user-${user.id}`)
        .on('broadcast', { event: 'signal' }, ({ payload }) => {
          handleSignalMessage(payload);
        })
        .subscribe();
    }

    return () => {
      ws.close();
      wsRef.current = null;
      if (rtChannel && supabase) {
        supabase.removeChannel(rtChannel);
      }
    };
  }, [user, session?.access_token, handleSignalMessage]);

  const acquireUserMedia = async (type: CallType) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Your browser does not support WebRTC media capture (getUserMedia).');
    }
    const wantVideo = type === 'video' || type === 'group_video';
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: wantVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
    });
    localStreamRef.current = stream;
    setLocalStream(stream);
    setMicEnabled(true);
    setCamEnabled(wantVideo);
    return stream;
  };

  const startCall: CallContextValue['startCall'] = async ({ calleeIds, callType: type, conversationId, calleeNames }) => {
    setErrorMessage(null);
    if (calleeNames) {
      peerNamesRef.current = { ...peerNamesRef.current, ...calleeNames };
    }

    try {
      await acquireUserMedia(type);
      const { call, iceServers } = await apiRequest<{ call: { id: string }; iceServers: RTCIceServer[] }>('/api/calls', {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: conversationId || null,
          callee_ids: calleeIds,
          call_type: type,
        }),
      });

      if (Array.isArray(iceServers) && iceServers.length > 0) {
        iceServersRef.current = iceServers;
      }

      invitedPeersRef.current = new Set(calleeIds);
      setCallId(call.id);
      setCallType(type);
      setStatus('calling');

      for (const targetId of calleeIds) {
        await sendSignal(targetId, 'call-invite', call.id, {
          callType: type,
          fromUsername: profile?.username || 'ConnectHub User',
          fromAvatar: profile?.avatar_url || '',
        });
      }
    } catch (err: any) {
      cleanupCallResources();
      setErrorMessage(err?.message || 'Unable to start call. Check camera/microphone permissions.');
      setStatus('failed');
    }
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall) return;
    setErrorMessage(null);
    try {
      const iceRes = await apiRequest<{ iceServers: RTCIceServer[] }>('/api/calls/ice-servers').catch(() => null);
      if (iceRes?.iceServers?.length) iceServersRef.current = iceRes.iceServers;

      await acquireUserMedia(incomingCall.callType);
      setStatus('connecting');
      await sendSignal(incomingCall.fromUserId, 'call-accept', incomingCall.callId, {});
      setIncomingCall(null);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Camera/microphone permission denied');
      setStatus('failed');
      await rejectIncomingCall();
    }
  };

  const rejectIncomingCall = async () => {
    if (!incomingCall) return;
    const cid = incomingCall.callId;
    await sendSignal(incomingCall.fromUserId, 'call-reject', cid, {});
    await apiRequest(`/api/calls/${cid}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'rejected' }),
    }).catch(() => {});
    cleanupCallResources();
    setStatus('idle');
    setCallId(null);
  };

  const endCall = async () => {
    const cid = callIdRef.current;
    const peerIds = new Set([...peersRef.current.keys(), ...invitedPeersRef.current]);
    for (const pid of peerIds) {
      if (cid) await sendSignal(pid, 'call-end', cid, {});
    }
    if (cid) {
      await apiRequest(`/api/calls/${cid}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ended' }),
      }).catch(() => {});
    }
    cleanupCallResources();
    setStatus('idle');
    setCallId(null);
    setErrorMessage(null);
  };

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicEnabled(next);
  };

  const toggleCam = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camEnabled;
    stream.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamEnabled(next);
  };

  const toggleSpeaker = () => {
    setSpeakerEnabled((s) => !s);
  };

  return (
    <CallContext.Provider
      value={{
        callId,
        callType,
        status,
        errorMessage,
        localStream,
        remotePeers,
        incomingCall,
        micEnabled,
        camEnabled,
        speakerEnabled,
        durationSeconds,
        startCall,
        acceptIncomingCall,
        rejectIncomingCall,
        endCall,
        toggleMic,
        toggleCam,
        toggleSpeaker,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall() {
  return useContext(CallContext);
}
