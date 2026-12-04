// A drawn picture for each game square: what playing it looks like. Original drawings, no brands.
export function GameArt({ game }: { game: 'presyo' | 'kasya' | 'tugma' }) {
  if (game === 'presyo')
    return (
      <svg viewBox="0 0 160 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="160" height="130" fill="#ffd54a" />
        <circle cx="132" cy="24" r="30" fill="#ffe58f" />
        <rect x="26" y="36" width="52" height="74" rx="8" fill="#e5533d" />
        <rect x="34" y="52" width="36" height="30" rx="5" fill="#fff" />
        <circle cx="52" cy="67" r="9" fill="#ffb347" />
        <rect x="32" y="28" width="40" height="10" rx="3" fill="#b8bcc4" />
        <g transform="rotate(14 110 76)">
          <path d="M80 62h44l18 18-18 18H80z" fill="#fff" stroke="#4a1f6e" strokeWidth="3" strokeLinejoin="round" />
          <circle cx="124" cy="80" r="4" fill="#4a1f6e" />
          <text x="99" y="89" textAnchor="middle" fontSize="26" fontWeight="800" fill="#4a1f6e">₱?</text>
        </g>
        <path d="M100 22l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#fff" />
      </svg>
    );
  if (game === 'kasya')
    return (
      <svg viewBox="0 0 160 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="160" height="130" fill="#8fe0c8" />
        <circle cx="26" cy="22" r="28" fill="#b9efdf" />
        <rect x="46" y="24" width="22" height="52" rx="6" fill="#7a4fb0" transform="rotate(-12 57 50)" />
        <rect x="72" y="32" width="30" height="44" rx="5" fill="#ff8a5c" />
        <path d="M112 30c16 6 20 24 8 40l-16-4c10-12 12-24 8-36z" fill="#ffd54a" />
        <path d="M30 68h100l-12 48H42z" fill="#c98a3f" />
        <path d="M30 68h100M46 84h68M49 99h62M62 68v48M80 68v48M98 68v48" stroke="#8d5a22" strokeWidth="3" fill="none" />
        <circle cx="134" cy="104" r="18" fill="#fff" />
        <text x="134" y="109" textAnchor="middle" fontSize="13" fontWeight="800" fill="#1f7a3d">₱500</text>
      </svg>
    );
  return (
    <svg viewBox="0 0 320 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="130" fill="#f7b3d2" />
      <circle cx="292" cy="20" r="40" fill="#fbd3e5" />
      <circle cx="22" cy="118" r="34" fill="#fbd3e5" />
      <g transform="rotate(-9 90 66)">
        <rect x="62" y="24" width="58" height="82" rx="10" fill="#4a1f6e" />
        <text x="91" y="79" textAnchor="middle" fontSize="38" fontWeight="800" fill="#fff">?</text>
      </g>
      <g>
        <rect x="132" y="18" width="58" height="82" rx="10" fill="#fff" />
        <path d="M161 44c8-10 24-2 18 12-3 12-12 18-18 14-6 4-15-2-18-14-6-14 10-22 18-12z" fill="#e5533d" />
        <path d="M161 44c0-7 4-11 10-12" stroke="#2f8f4e" strokeWidth="4" fill="none" strokeLinecap="round" />
      </g>
      <g transform="rotate(9 232 66)">
        <rect x="202" y="24" width="58" height="82" rx="10" fill="#fff" />
        <path d="M231 50c8-10 24-2 18 12-3 12-12 18-18 14-6 4-15-2-18-14-6-14 10-22 18-12z" fill="#e5533d" />
        <path d="M231 50c0-7 4-11 10-12" stroke="#2f8f4e" strokeWidth="4" fill="none" strokeLinecap="round" />
      </g>
      <path d="M284 78l4 11 11 4-11 4-4 11-4-11-11-4 11-4zM40 28l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#fff" />
    </svg>
  );
}
