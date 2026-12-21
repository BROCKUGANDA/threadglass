import React from 'react';

interface LogoProps {
  variant?: 'full' | 'icon' | 'monochrome';
  theme?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
}

export const ThreadglassLogo: React.FC<LogoProps> = ({
  variant = 'full',
  theme = 'dark',
  size = 'md',
  animated = false,
}) => {
  const dim = size === 'sm' ? 22 : size === 'lg' ? 36 : 28;
  const textColor = theme === 'dark' ? 'text-[#E9E7DF]' : 'text-[#0B1012]';
  const primaryStroke =
    variant === 'monochrome'
      ? theme === 'dark'
        ? '#E9E7DF'
        : '#0B1012'
      : '#E99A65';
  const secondaryStroke =
    variant === 'monochrome'
      ? theme === 'dark'
        ? '#A3B1AC'
        : '#4B5563'
      : '#86C7CF';
  const coreFill =
    variant === 'monochrome'
      ? theme === 'dark'
        ? '#E9E7DF'
        : '#0B1012'
      : '#BCE4D3';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={animated ? 'transition-transform duration-500 hover:rotate-45' : ''}
      >
        <circle
          cx="18"
          cy="18"
          r="14.5"
          stroke={theme === 'dark' ? '#293638' : '#CBD5E1'}
          strokeWidth="1"
          strokeDasharray="2 2"
        />
        <path
          d="M5 18C10.5 9.5 25.5 9.5 31 18C25.5 26.5 10.5 26.5 5 18Z"
          stroke={primaryStroke}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M18 5C26.5 10.5 26.5 25.5 18 31C9.5 25.5 9.5 10.5 18 5Z"
          stroke={secondaryStroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <line
          x1="8.5"
          y1="8.5"
          x2="27.5"
          y2="27.5"
          stroke={primaryStroke}
          strokeOpacity="0.45"
          strokeWidth="1"
        />
        <circle cx="18" cy="18" r="2.75" fill={coreFill} />
      </svg>
      {variant === 'full' && (
        <span
          className={`font-display font-semibold tracking-tight ${
            size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-xl' : 'text-base'
          } ${textColor}`}
        >
          THREADGLASS
        </span>
      )}
    </span>
  );
};
