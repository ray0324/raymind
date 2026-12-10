/**
 * Renders the brand 3D-ribbon vector emblem as an inline SVG with scoped `<defs>` IDs
 * so multiple instances (e.g. Welcome Screen & Top Toolbar) never suffer ID collisions.
 */
export function createBrandLogoSvg(
  idPrefix: string,
  size: number,
  className = ''
): string {
  const cls = className ? ` class="${className}"` : '';
  const p = idPrefix;
  return `<svg${cls} width="${size}" height="${size}" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${p}-top-arm" x1="100" y1="19" x2="96" y2="96" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#27A3FF" />
      <stop offset="48%" stop-color="#3572F0" />
      <stop offset="85%" stop-color="#3E47DC" />
      <stop offset="100%" stop-color="#3531C7" />
    </linearGradient>
    <linearGradient id="${p}-left-up-arm" x1="18" y1="68" x2="78" y2="98" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#269EFF" />
      <stop offset="56%" stop-color="#2D75EE" />
      <stop offset="100%" stop-color="#2540C6" />
    </linearGradient>
    <linearGradient id="${p}-upper-shadow" x1="88" y1="90" x2="72" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1E1C8F" stop-opacity="0.46" />
      <stop offset="55%" stop-color="#2828A8" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#2828A8" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-upper-fold" x1="38" y1="108" x2="120" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3997FC" />
      <stop offset="42%" stop-color="#5B85F8" />
      <stop offset="76%" stop-color="#7F6EF2" />
      <stop offset="100%" stop-color="#9A5CED" />
    </linearGradient>
    <linearGradient id="${p}-upper-lip-glow" x1="78" y1="88" x2="96" y2="112" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#C8DCFF" stop-opacity="0.62" />
      <stop offset="32%" stop-color="#9CB4FF" stop-opacity="0.18" />
      <stop offset="100%" stop-color="#9CB4FF" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-lower-main" x1="16" y1="166" x2="188" y2="96" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2592FA" />
      <stop offset="28%" stop-color="#335CE7" />
      <stop offset="54%" stop-color="#8B4AE9" />
      <stop offset="78%" stop-color="#EB489C" />
      <stop offset="100%" stop-color="#FF7B78" />
    </linearGradient>
    <linearGradient id="${p}-lower-left-twist" x1="22" y1="162" x2="108" y2="112" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2594FA" />
      <stop offset="52%" stop-color="#325BE8" />
      <stop offset="86%" stop-color="#393AD4" />
      <stop offset="100%" stop-color="#3528B8" />
    </linearGradient>
    <linearGradient id="${p}-diag-shadow" x1="100" y1="126" x2="72" y2="102" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1D1A8C" stop-opacity="0.44" />
      <stop offset="52%" stop-color="#24209E" stop-opacity="0.14" />
      <stop offset="100%" stop-color="#24209E" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-center-sweep" x1="62" y1="162" x2="146" y2="110" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#587AF9" />
      <stop offset="32%" stop-color="#8256F4" />
      <stop offset="68%" stop-color="#A849E6" />
      <stop offset="100%" stop-color="#DA56C6" />
    </linearGradient>
    <linearGradient id="${p}-center-sheen" x1="94" y1="114" x2="128" y2="146" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#DEC6FF" stop-opacity="0.34" />
      <stop offset="65%" stop-color="#C89EFF" stop-opacity="0.1" />
      <stop offset="100%" stop-color="#C89EFF" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-right-wings" x1="134" y1="122" x2="191" y2="122" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#9A269C" />
      <stop offset="24%" stop-color="#D23799" />
      <stop offset="62%" stop-color="#FA5889" />
      <stop offset="100%" stop-color="#FF8378" />
    </linearGradient>
    <linearGradient id="${p}-right-fold-shadow" x1="138" y1="122" x2="168" y2="122" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#6A147D" stop-opacity="0.5" />
      <stop offset="45%" stop-color="#8B1E8C" stop-opacity="0.18" />
      <stop offset="100%" stop-color="#8B1E8C" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-upper-rim" x1="46" y1="108" x2="118" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#8AD0FF" stop-opacity="0.2" />
      <stop offset="42%" stop-color="#C2D2FF" stop-opacity="0.72" />
      <stop offset="85%" stop-color="#D9B6FF" stop-opacity="0.58" />
      <stop offset="100%" stop-color="#D9B6FF" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-center-rim" x1="56" y1="168" x2="136" y2="86" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#76C0FF" stop-opacity="0.2" />
      <stop offset="40%" stop-color="#B6AEFF" stop-opacity="0.76" />
      <stop offset="82%" stop-color="#F1A2EC" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#F1A2EC" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="${p}-right-rim" x1="154" y1="68" x2="156" y2="176" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFB2DA" stop-opacity="0.12" />
      <stop offset="28%" stop-color="#FBB6FA" stop-opacity="0.82" />
      <stop offset="56%" stop-color="#F4B2F8" stop-opacity="0.88" />
      <stop offset="85%" stop-color="#EB98EE" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#EB98EE" stop-opacity="0" />
    </linearGradient>
    <clipPath id="${p}-clip-upper">
      <path d="M 100 19 C 111.05 19 120 27.95 120 39 L 120 62 C 120 90 95 115 65 115 C 50 115 35 109 20.5 99.6 C 11.4 94.1 7.6 82.4 12.1 72.6 C 16.9 62.3 29.2 58.6 39.2 64.1 C 51.5 70.9 62.5 80.5 71 86.2 C 75.8 89.4 80 86.5 80 80 L 80 39 C 80 27.95 88.95 19 100 19 Z" />
    </clipPath>
    <clipPath id="${p}-clip-lower">
      <path d="M 159.4 64.8 C 168.4 58.6 180.9 61.2 186.8 70.4 C 192.9 79.9 189.9 92.6 180.2 98.5 C 169.5 105 157.5 109.2 145.5 114.2 C 138.2 117.2 138.2 126.8 145.5 129.8 C 157.5 134.8 169.5 139 180.2 145.5 C 189.9 151.4 192.9 164.1 186.8 173.6 C 180.9 182.8 168.4 185.4 159.4 179.2 C 146 170 131 154 118.5 146.5 C 109 140.8 97.5 140.8 88 146.5 C 75.5 154 57 170 42.5 179.2 C 33.4 185 21.1 182.3 15.2 173.1 C 9.1 163.6 12.1 150.9 21.8 145 C 36.5 136 56 129 82.5 127.5 C 94.5 126.8 103.5 121.5 115 110 C 129.5 95.5 145.5 74.4 159.4 64.8 Z" />
    </clipPath>
  </defs>
  <g clip-path="url(#${p}-clip-upper)">
    <rect x="6" y="16" width="120" height="104" fill="url(#${p}-top-arm)" />
    <path d="M 6 54 L 46 54 C 60 68 72 82 82 88 C 76 105 56 114 32 114 L 6 114 Z" fill="url(#${p}-left-up-arm)" />
    <path d="M 6 106 C 48 110 73 102 79.5 89.5 C 95 91.5 113 80 122 52 L 122 24 L 6 24 Z" fill="url(#${p}-upper-shadow)" />
    <path d="M 26 104 C 52 110.5 72.5 103 79.5 89.5 C 95 91.8 113.5 81 122 52 L 124 74 C 118 103 92 118 62 118 C 46 118 32 112 22 105 Z" fill="url(#${p}-upper-fold)" />
    <path d="M 26 104 C 52 110.5 72.5 103 79.5 89.5 C 95 91.8 113.5 81 122 52 L 124 74 C 118 103 92 118 62 118 C 46 118 32 112 22 105 Z" fill="url(#${p}-upper-lip-glow)" />
    <path d="M 42 106.8 C 60 109.2 73.5 101.8 79.5 89.5 C 95 91.5 113 80.5 120.5 54" stroke="url(#${p}-upper-rim)" stroke-width="1.5" stroke-linecap="round" fill="none" />
  </g>
  <g clip-path="url(#${p}-clip-lower)">
    <rect x="6" y="56" width="190" height="132" fill="url(#${p}-lower-main)" />
    <path d="M 6 126 L 106 112 L 138 82 C 112 110 86 140 48 186 L 6 190 Z" fill="url(#${p}-lower-left-twist)" />
    <path d="M 6 126 L 106 112 L 138 82 C 112 110 86 140 48 186 L 6 190 Z" fill="url(#${p}-diag-shadow)" />
    <path d="M 48 180 C 76 146 104 115 148 72 C 134 100 132 124 140 154 C 144 166 152 175 164 185 L 112 152 C 98 142 84 146 48 180 Z" fill="url(#${p}-center-sweep)" />
    <path d="M 74 152 C 94 132 114 123 136 126 C 134 111 138 92 148 72 C 118 102 96 127 74 152 Z" fill="url(#${p}-center-sheen)" />
    <path d="M 54 170 C 82 140 107 114 138 82" stroke="url(#${p}-center-rim)" stroke-width="1.5" stroke-linecap="round" fill="none" />
    <path d="M 157 62 C 135 90 132 122 142 154 C 146 167 154 176 164 184 L 196 184 L 196 58 Z" fill="url(#${p}-right-wings)" />
    <path d="M 157 62 C 135 90 132 122 142 154 C 146 167 154 176 164 184 L 196 184 L 196 58 Z" fill="url(#${p}-right-fold-shadow)" />
    <path d="M 156 66 C 136.5 92 133.5 122 143 153 C 146.5 164 152 172 159 178" stroke="url(#${p}-right-rim)" stroke-width="1.8" stroke-linecap="round" fill="none" />
  </g>
</svg>`;
}
