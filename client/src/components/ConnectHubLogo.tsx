interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}

export function ConnectHubLogo({ size = 'md', showText = true }: LogoProps) {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-9 h-9',
    lg: 'w-12 h-12',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
  };

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div className={`${iconSizes[size]} flex items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm`}>
        <svg viewBox="0 0 40 40" className="w-5 h-5" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M27.5 13.2C25.6 10.6 22.5 9 19 9C13.2 9 8.5 13.7 8.5 19.5C8.5 25.3 13.2 30 19 30C22.6 30 25.8 28.2 27.7 25.5"
            stroke="white"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <circle cx="29.5" cy="19.5" r="3.6" fill="#A5B4FC" />
          <circle cx="19" cy="19.5" r="2.5" fill="white" />
        </svg>
      </div>
      {showText && (
        <span className={`${textSizes[size]} font-bold tracking-tight font-display`}>
          <span className="text-slate-900 dark:text-white">Connect</span>
          <span className="text-indigo-600 dark:text-indigo-400">Hub</span>
        </span>
      )}
    </div>
  );
}
