// Subtle bookshelf backdrop for auth pages: rows of book spines on
// shelves, drawn as one repeating SVG pattern in flat ice blue at
// very low opacity. Elegant, not busy; theme-aware via currentColor
// (deep ice on white, bright ice on graphite). No gradients.
export function AuthBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#F4FAFE] text-ice-deep/[0.13] dark:bg-transparent dark:text-ice/[0.09]"
    >
      <svg className="h-full w-full" aria-hidden="true">
        <defs>
          <pattern
            id="auth-shelf"
            width="264"
            height="196"
            patternUnits="userSpaceOnUse"
          >
            {/* shelf line */}
            <rect x="0" y="168" width="264" height="3" fill="currentColor" />
            {/* book spines: varied widths/heights, a few leaning */}
            <g fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="14" y="58" width="26" height="110" rx="3" />
              <rect x="44" y="44" width="20" height="124" rx="3" />
              <rect x="68" y="70" width="30" height="98" rx="3" />
              <rect x="102" y="50" width="18" height="118" rx="3" />
              <path d="M126 168 L140 62 L158 66 L146 168 Z" />
              <rect x="164" y="64" width="28" height="104" rx="3" />
              <rect x="196" y="40" width="20" height="128" rx="3" />
              <rect x="220" y="76" width="32" height="92" rx="3" />
            </g>
            {/* spine title bands */}
            <g stroke="currentColor" strokeWidth="2">
              <path d="M20 78h14M50 64h8M76 92h14M107 70h8M172 86h12M201 60h10M228 96h16" />
              <path d="M20 146h14M76 146h14M172 146h12M228 146h16" />
            </g>
            {/* one filled spine per shelf for a whisper of color */}
            <rect
              x="44"
              y="44"
              width="20"
              height="124"
              rx="3"
              fill="currentColor"
              opacity="0.55"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#auth-shelf)" />
      </svg>
    </div>
  );
}
