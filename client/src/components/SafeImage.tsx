import { useState } from 'react';

/**
 * Renders an image with an automatic fallback UI (initials avatar or gradient surface)
 * if the source URL is missing or fails to load, preventing broken image icons.
 */
export function SafeAvatar({
  src,
  username,
  className = 'w-full h-full object-cover',
  fallbackClassName = 'text-xs font-bold text-white',
}: {
  src?: string | null;
  username?: string | null;
  className?: string;
  fallbackClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  const label = (username || 'CH').slice(0, 2).toUpperCase();

  if (!src || failed) {
    return <span className={fallbackClassName}>{label}</span>;
  }

  return <img src={src} alt={username || 'User avatar'} onError={() => setFailed(true)} className={className} />;
}

export function SafeMediaImage({
  src,
  alt,
  className = 'w-full h-full object-cover',
  loading = 'lazy',
}: {
  src?: string | null;
  alt?: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full min-h-[140px] ch-gradient-electric flex flex-col items-center justify-center p-4 text-center text-white/90">
        <span className="text-xs font-bold tracking-wider uppercase opacity-90">ConnectHub Media</span>
        {alt && <span className="text-xs opacity-75 mt-1 line-clamp-2 max-w-[240px]">{alt}</span>}
      </div>
    );
  }

  return <img src={src} alt={alt || 'Media'} loading={loading} onError={() => setFailed(true)} className={className} />;
}
