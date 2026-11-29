import React, { useState, useEffect } from 'react';

/**
 * Avatar renderer supporting:
 * 1. Real profile photos (Google OAuth default or custom gallery upload via `avatarUrl`)
 * 2. Automatic fallback to minimal geometric SVG glyph when no photo or image fails
 */
export function FunkyLogo({
  avatarId = 'orb',
  avatarUrl = null,
  accentColor = '#CCFF00',
  size = 44,
  alt = '',
  className = '',
}) {
  const s = size;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={alt}
        width={s}
        height={s}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        style={{ width: s, height: s }}
        className={`shrink-0 rounded-full bg-[#111215] object-cover ${className}`}
      />
    );
  }

  const renderGlyph = () => {
    switch (avatarId) {
      case 'prism':
        return (
          <g>
            <polygon
              points="20,6 34,31 6,31"
              fill="none"
              stroke={accentColor}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <polygon points="20,14 27,27 13,27" fill={accentColor} opacity="0.9" />
            <circle cx="20" cy="22" r="2.2" fill="#090A0F" />
          </g>
        );
      case 'bot':
        return (
          <g>
            <rect
              x="8"
              y="11"
              width="24"
              height="20"
              rx="5"
              fill="#171923"
              stroke={accentColor}
              strokeWidth="2.4"
            />
            <line x1="20" y1="6" x2="20" y2="11" stroke={accentColor} strokeWidth="2.4" />
            <circle cx="20" cy="5" r="2" fill={accentColor} />
            <circle cx="15" cy="19" r="2.5" fill={accentColor} />
            <circle cx="25" cy="19" r="2.5" fill={accentColor} />
            <rect x="14" y="25" width="12" height="2.2" rx="1" fill={accentColor} />
          </g>
        );
      case 'cat':
        return (
          <g>
            <path
              d="M9 13 L12 7 L17 12 H23 L28 7 L31 13 V27 C31 30 28 32 20 32 C12 32 9 30 9 27 Z"
              fill="#171923"
              stroke={accentColor}
              strokeWidth="2.3"
              strokeLinejoin="round"
            />
            <circle cx="15.5" cy="20" r="2.2" fill={accentColor} />
            <circle cx="24.5" cy="20" r="2.2" fill={accentColor} />
            <polygon points="20,23 18,26 22,26" fill={accentColor} />
          </g>
        );
      case 'bolt':
        return (
          <g>
            <polygon
              points="22,6 10,22 19,22 17,34 30,18 21,18"
              fill={accentColor}
              stroke="#090A0F"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>
        );
      case 'vinyl':
        return (
          <g>
            <circle cx="20" cy="20" r="13" fill="#171923" stroke={accentColor} strokeWidth="2.4" />
            <circle cx="20" cy="20" r="8.5" fill="none" stroke={accentColor} strokeWidth="1.2" strokeDasharray="3 2" />
            <circle cx="20" cy="20" r="4" fill={accentColor} />
            <circle cx="20" cy="20" r="1.4" fill="#090A0F" />
          </g>
        );
      case 'ghost':
        return (
          <g>
            <path
              d="M10 31 V18 C10 11.5 14.5 7 20 7 C25.5 7 30 11.5 30 18 V31 L26 27.5 L23 31 L20 27.5 L17 31 L14 27.5 Z"
              fill={accentColor}
            />
            <circle cx="16" cy="18" r="2.3" fill="#090A0F" />
            <circle cx="24" cy="18" r="2.3" fill="#090A0F" />
          </g>
        );
      case 'alien':
        return (
          <g>
            <ellipse cx="20" cy="22" rx="13" ry="6" fill="#171923" stroke={accentColor} strokeWidth="2.3" />
            <path d="M13 19 C13 13 16 10 20 10 C24 10 27 13 27 19" fill={accentColor} opacity="0.9" />
            <circle cx="13" cy="22" r="1.5" fill={accentColor} />
            <circle cx="20" cy="23" r="1.5" fill={accentColor} />
            <circle cx="27" cy="22" r="1.5" fill={accentColor} />
          </g>
        );
      case 'orb':
      default:
        return (
          <g>
            <circle cx="20" cy="20" r="12" fill="none" stroke={accentColor} strokeWidth="2.5" />
            <rect x="14" y="14" width="12" height="12" rx="2" transform="rotate(45 20 20)" fill={accentColor} />
            <circle cx="20" cy="20" r="2.5" fill="#090A0F" />
          </g>
        );
    }
  };

  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 40 40"
      className={`shrink-0 rounded-full bg-[#0E1017] ${className}`}
      aria-hidden="true"
    >
      {renderGlyph()}
    </svg>
  );
}
