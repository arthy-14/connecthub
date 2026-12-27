import { useEffect, useRef } from 'react';
import { Mic, MicOff, Phone, PhoneOff, User, Video, VideoOff, Volume2, VolumeX, AlertCircle } from 'lucide-react';
import { useCall } from '../context/CallContext';

function VideoTile({
  stream,
  muted,
  label,
  audioOnly = false,
}: {
  stream: MediaStream;
  muted?: boolean;
  label: string;
  audioOnly?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (videoRef.current && !audioOnly) {
      videoRef.current.srcObject = stream;
    }
    if (audioRef.current && audioOnly) {
      audioRef.current.srcObject = stream;
    }
  }, [stream, audioOnly]);

  if (audioOnly) {
    return (
      <div className="rounded-2xl bg-slate-900 border border-zinc-800 aspect-video flex flex-col items-center justify-center gap-3 p-6">
        <audio ref={audioRef} autoPlay muted={muted} />
        <div className="w-16 h-16 rounded-full bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
          <User className="w-8 h-8" />
        </div>
        <span className="text-sm font-semibold text-white">{label}</span>
        <span className="text-xs text-emerald-400">Audio active</span>
      </div>
    );
  }

  return (
    <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-zinc-800 aspect-video flex items-center justify-center">
      <video ref={videoRef} autoPlay playsInline muted={muted} className="w-full h-full object-cover" />
      <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg text-xs font-medium bg-black/75 text-white">
        {label}
      </span>
    </div>
  );
}

function formatDuration(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CallModal() {
  const {
    status,
    callType,
    errorMessage,
    localStream,
    remotePeers,
    incomingCall,
    micEnabled,
    camEnabled,
    speakerEnabled,
    durationSeconds,
    acceptIncomingCall,
    rejectIncomingCall,
    endCall,
    toggleMic,
    toggleCam,
    toggleSpeaker,
  } = useCall();

  if (status === 'idle') return null;

  const isAudioOnly = callType === 'audio';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-[#12151E] border border-zinc-800 p-6 shadow-2xl">
        {status === 'incoming' && incomingCall ? (
          <div className="flex flex-col items-center text-center py-8 space-y-6">
            <div className="w-20 h-20 rounded-full bg-indigo-600/20 border-2 border-indigo-500 flex items-center justify-center overflow-hidden">
              {incomingCall.fromAvatar ? (
                <img src={incomingCall.fromAvatar} alt={incomingCall.fromUsername} className="w-full h-full object-cover" />
              ) : (
                <span className="text-2xl font-bold text-indigo-300">
                  {incomingCall.fromUsername.slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-indigo-400 font-semibold">
                Incoming {incomingCall.callType.replace('_', ' ')} call
              </p>
              <h2 className="text-2xl font-bold text-white mt-1">@{incomingCall.fromUsername}</h2>
            </div>
            <div className="flex items-center gap-6">
              <button
                onClick={rejectIncomingCall}
                className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition"
                aria-label="Decline call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <button
                onClick={acceptIncomingCall}
                className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center transition"
                aria-label="Accept call"
              >
                <Phone className="w-6 h-6" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {callType.replace('_', ' ')} • WebRTC
                </p>
                <h3 className="text-lg font-bold text-white">
                  {status === 'calling' && 'Calling...'}
                  {status === 'connecting' && 'Connecting peer...'}
                  {status === 'connected' && `Connected • ${formatDuration(durationSeconds)}`}
                  {status === 'failed' && 'Connection Failed'}
                  {status === 'ended' && 'Call Ended'}
                </h3>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  status === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : status === 'failed'
                    ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                    : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {status.toUpperCase()}
              </span>
            </div>

            {errorMessage && (
              <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className={`grid gap-4 ${remotePeers.length > 1 ? 'grid-cols-2' : 'grid-cols-1 md:grid-cols-2'}`}>
              {remotePeers.map((peer) => (
                <VideoTile
                  key={peer.userId}
                  stream={peer.stream}
                  muted={!speakerEnabled}
                  audioOnly={isAudioOnly}
                  label={peer.username ? `@${peer.username}` : 'Remote Participant'}
                />
              ))}
              {localStream && (
                <VideoTile stream={localStream} muted audioOnly={isAudioOnly} label="You (Local)" />
              )}
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={toggleMic}
                className={`p-3.5 rounded-full transition ${
                  micEnabled ? 'bg-zinc-800 hover:bg-zinc-700 text-white' : 'bg-rose-600 text-white'
                }`}
                title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
              >
                {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
              </button>

              {!isAudioOnly && (
                <button
                  onClick={toggleCam}
                  className={`p-3.5 rounded-full transition ${
                    camEnabled ? 'bg-zinc-800 hover:bg-zinc-700 text-white' : 'bg-rose-600 text-white'
                  }`}
                  title={camEnabled ? 'Turn camera off' : 'Turn camera on'}
                >
                  {camEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                </button>
              )}

              <button
                onClick={toggleSpeaker}
                className={`p-3.5 rounded-full transition ${
                  speakerEnabled ? 'bg-zinc-800 hover:bg-zinc-700 text-white' : 'bg-amber-600 text-white'
                }`}
                title={speakerEnabled ? 'Mute speaker' : 'Unmute speaker'}
              >
                {speakerEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </button>

              <button
                onClick={endCall}
                className="px-5 py-3.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm flex items-center gap-2 transition"
              >
                <PhoneOff className="w-5 h-5" />
                <span>End Call</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
