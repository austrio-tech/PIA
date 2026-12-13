// The Agency's emblem as an agent badge: an original design (gold shield with "PIA", wings, a compass star, a python
// coiled round the rim, a ribbon with the badge's title, and a name plate). Pure SVG, so it renders on the server,
// scales to any size, and downloads as SVG or PNG (components/BadgeDownload.tsx). Fonts are system ones, so a
// downloaded copy looks the same everywhere.

import type { Badge, BadgeTone } from "@/lib/badges.ts";

const TONES: Record<BadgeTone, { hi: string; a: string; b: string; c: string; lo: string; edge: string; snake: string }> = {
  gold: { hi: "#fff4c8", a: "#f5cf6a", b: "#d79a2b", c: "#a86a14", lo: "#6e430a", edge: "#4a2e06", snake: "#b8861f" },
  silver: { hi: "#ffffff", a: "#e4e9ef", b: "#b5bfcb", c: "#86919e", lo: "#555e69", edge: "#2f353c", snake: "#8f9aa6" },
  bronze: { hi: "#ffe1c2", a: "#e7a56b", b: "#b8743d", c: "#8a4f22", lo: "#5c3213", edge: "#3a1e0a", snake: "#9a5f2c" },
};

const C = { x: 240, y: 262 }; // centre of the ring

function starPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

/** One blade of the compass star: a two-tone point from the centre outwards. */
function blade(deg: number, length: number, width: number) {
  const a = (deg * Math.PI) / 180;
  const tip = [C.x + length * Math.cos(a), C.y + length * Math.sin(a)];
  const p = [-Math.sin(a) * width, Math.cos(a) * width];
  const f = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;
  return {
    light: `${f(tip[0], tip[1])} ${f(C.x + p[0], C.y + p[1])} ${f(C.x, C.y)}`,
    dark: `${f(tip[0], tip[1])} ${f(C.x, C.y)} ${f(C.x - p[0], C.y - p[1])}`,
  };
}

const BLADES = [blade(225, 215, 30), blade(315, 215, 30), blade(135, 215, 30), blade(45, 215, 30), blade(90, 245, 30)];

// One wing (the left); the right one is its mirror image. Drawn in the ring's coordinates, so tips reach past x=0
// (the badge is drawn 40 units in from the left edge).
const WING = [
  "M205,172 C150,116 58,74 -30,70 C4,94 18,110 24,122 C100,126 160,148 205,190 Z",
  "M205,190 C155,156 78,132 -14,134 C18,154 32,168 38,180 C110,182 165,196 205,212 Z",
  "M205,212 C160,190 98,178 16,184 C42,202 54,214 60,226 C124,224 172,232 205,238 Z",
  "M205,238 C170,228 122,226 64,236 C86,252 98,264 104,276 C150,268 185,266 205,268 Z",
];
// Feather lines on each wing layer, for texture.
const FEATHERS = [
  "M150,132 C110,112 60,98 10,96",
  "M150,170 C110,156 60,148 14,150",
  "M150,202 C115,196 80,194 44,198",
  "M150,236 C125,234 100,236 80,242",
];

const SHIELD = "M168,184 L312,184 L312,252 C312,302 282,334 240,356 C198,334 168,302 168,252 Z";

export function AgentBadge({
  badge,
  codename,
  agentId,
  id,
  size = 240,
}: {
  badge: Badge;
  codename: string;
  agentId: string;
  id: string; // unique on the page: used for the SVG's own gradient ids and by the download buttons
  size?: number;
}) {
  const t = TONES[badge.tone];
  const g = (name: string) => `${id}-${name}`;
  const url = (name: string) => `url(#${g(name)})`;
  const nameSize = Math.min(20, Math.floor(330 / Math.max(1, codename.length)));
  return (
    <svg
      id={id}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 560 520"
      width={size}
      height={Math.round((size * 520) / 560)}
      role="img"
      aria-label={`${badge.name} badge for ${codename}`}
    >
      <defs>
        <linearGradient id={g("gold")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={t.hi} />
          <stop offset="0.25" stopColor={t.a} />
          <stop offset="0.55" stopColor={t.b} />
          <stop offset="0.8" stopColor={t.c} />
          <stop offset="1" stopColor={t.lo} />
        </linearGradient>
        <linearGradient id={g("dark")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={t.c} />
          <stop offset="1" stopColor={t.edge} />
        </linearGradient>
        <radialGradient id={g("enamel")} cx="0.5" cy="0.42" r="0.65">
          <stop offset="0" stopColor="#24467f" />
          <stop offset="1" stopColor="#0a1630" />
        </radialGradient>
        <linearGradient id={g("band")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#152c56" />
          <stop offset="1" stopColor="#09142c" />
        </linearGradient>
        <clipPath id={g("shield")}>
          <path d={SHIELD} />
        </clipPath>
        <path id={g("rim-text")} d="M116.9 306.8 A131 131 0 0 0 363.1 306.8" />
        <path id={g("ribbon-text")} d="M146,146 Q240,104 334,146" />
      </defs>

      <g transform="translate(40 0)">
      {/* compass star behind everything */}
      {BLADES.map((b, i) => (
        <g key={i}>
          <polygon points={b.light} fill={url("gold")} />
          <polygon points={b.dark} fill={url("dark")} />
        </g>
      ))}

      {/* wings */}
      {[undefined, "translate(480 0) scale(-1 1)"].map((transform, side) => (
        <g key={side} transform={transform}>
          {WING.map((d, i) => (
            <path key={i} d={d} fill={url("gold")} stroke={t.edge} strokeWidth="1.6" strokeLinejoin="round" />
          ))}
          {FEATHERS.map((d, i) => (
            <path key={`f${i}`} d={d} fill="none" stroke={t.c} strokeWidth="1.2" opacity="0.7" strokeLinecap="round" />
          ))}
        </g>
      ))}

      {/* the ring: gold rim, navy band with the agency's name, gold inner rim, enamel */}
      <circle cx={C.x} cy={C.y} r="154" fill={t.edge} />
      <circle cx={C.x} cy={C.y} r="150" fill={url("gold")} />
      <circle cx={C.x} cy={C.y} r="141" fill={url("band")} />
      <circle cx={C.x} cy={C.y} r="126" fill="none" stroke={t.a} strokeWidth="1.2" strokeDasharray="1 7" opacity="0.6" />
      <text fontFamily="Arial, Helvetica, sans-serif" fontSize="13" fontWeight="700" letterSpacing="2.6" fill={url("gold")}>
        <textPath href={`#${g("rim-text")}`} startOffset="50%" textAnchor="middle">PYTHON INTELLIGENCE AGENCY</textPath>
      </text>
      <polygon points={starPoints(C.x - 127, C.y, 7)} fill={t.a} />
      <polygon points={starPoints(C.x + 127, C.y, 7)} fill={t.a} />
      <circle cx={C.x} cy={C.y} r="112" fill={url("gold")} />
      <circle cx={C.x} cy={C.y} r="105" fill={url("enamel")} />

      {/* the python, coiled round the rim; its ends hide under the ribbon, its head rises above it */}
      <path d="M276.3 116.5 A150 150 0 1 1 203.7 116.5" fill="none" stroke={t.snake} strokeWidth="13" strokeLinecap="round" />
      <path d="M276.3 116.5 A150 150 0 1 1 203.7 116.5" fill="none" stroke={t.edge} strokeWidth="13" strokeDasharray="3 6" opacity="0.5" />
      <path d="M276.3 116.5 A150 150 0 1 1 203.7 116.5" fill="none" stroke={t.hi} strokeWidth="1.4" opacity="0.55" />
      <path d="M240,118 L240,78" stroke={t.snake} strokeWidth="13" strokeLinecap="round" />
      <path d="M240,118 L240,78" stroke={t.edge} strokeWidth="13" strokeDasharray="3 6" opacity="0.5" />
      <path d="M240,38 L240,27 M240,27 L235,20 M240,27 L245,20" stroke="#b3261e" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M240,36 C254,40 261,56 259,69 C257,80 248,86 240,86 C232,86 223,80 221,69 C219,56 226,40 240,36 Z"
        fill={url("gold")} stroke={t.edge} strokeWidth="1.8" />
      <path d="M240,44 L240,78" stroke={t.c} strokeWidth="1.2" opacity="0.6" />
      <ellipse cx="232" cy="58" rx="3" ry="3.6" fill="#1a0f02" />
      <ellipse cx="248" cy="58" rx="3" ry="3.6" fill="#1a0f02" />

      {/* the shield */}
      <path d={SHIELD} fill={url("enamel")} />
      <g clipPath={url("shield")} opacity="0.07" fill="#ffffff" fontFamily="Consolas, 'Courier New', monospace" fontSize="15">
        {[204, 226, 248, 270, 292, 314, 336].map((y, i) => (
          <text key={y} x={i % 2 ? 160 : 172} y={y}>{"{ }  { }  { }  { }  { }"}</text>
        ))}
      </g>
      <path d={SHIELD} fill="none" stroke={t.edge} strokeWidth="12" strokeLinejoin="round" />
      <path d={SHIELD} fill="none" stroke={url("gold")} strokeWidth="8" strokeLinejoin="round" />
      <text x="242" y="285" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontSize="60" fontWeight="700"
        letterSpacing="3" fill="#000" opacity="0.45">PIA</text>
      <text x="240" y="282" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontSize="60" fontWeight="700"
        letterSpacing="3" fill={url("gold")} stroke={t.edge} strokeWidth="1.6">PIA</text>
      {[212, 240, 268].map((x) => (
        <polygon key={x} points={starPoints(x, 316, 8)} fill={url("gold")} stroke={t.edge} strokeWidth="0.8" />
      ))}

      {/* ribbon with the badge's title */}
      <path d="M138,134 L104,146 L118,157 L102,170 L142,164 Z" fill="#081126" stroke={url("gold")} strokeWidth="2" />
      <path d="M342,134 L376,146 L362,157 L378,170 L338,164 Z" fill="#081126" stroke={url("gold")} strokeWidth="2" />
      <path d="M132,126 Q240,82 348,126 L344,158 Q240,118 136,158 Z" fill={url("band")} stroke={url("gold")} strokeWidth="2.5" />
      <text fontFamily="Arial, Helvetica, sans-serif" fontSize="17" fontWeight="700" letterSpacing="4" fill={url("gold")}>
        <textPath href={`#${g("ribbon-text")}`} startOffset="50%" textAnchor="middle">{badge.title}</textPath>
      </text>

      {/* name plate */}
      <rect x="128" y="426" width="224" height="54" rx="9" fill={url("band")} stroke={url("gold")} strokeWidth="3" />
      <text x="240" y="452" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontSize={nameSize}
        fontWeight="700" fill={url("gold")}>{codename}</text>
      <text x="240" y="471" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="11" letterSpacing="3"
        fill="#c7d2e3">{agentId}</text>
      </g>
    </svg>
  );
}
