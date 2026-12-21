// Small pictures on the upgrade and supply cards (hud.gd CardIcon), redrawn
// as inline SVG in a 32x32 box. Which card gets which icon: game/hud_text.ts
// CARD_ICONS. The phone tool bar draws its tools with the same shapes
// (ToolIcon), plus a few that only tools need (select, coal, demolish, undo).
import * as Config from "../sim/config";
import type { Tool } from "../game/api";

const INK = Config.C_INK;
const C = 16;

function at(dx: number, dy: number): [number, number] {
  return [C + dx, C + dy];
}

function Line(p: { a: [number, number]; b: [number, number]; color: string; w: number; round?: boolean }) {
  return <line x1={p.a[0]} y1={p.a[1]} x2={p.b[0]} y2={p.b[1]} stroke={p.color} stroke-width={p.w} stroke-linecap={p.round === false ? "butt" : "round"} />;
}

function Shape({ kind }: { kind: string }) {
  switch (kind) {
    case "wind": {
      const blades = [0, 1, 2].map((k) => {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        return <Line key={k} a={at(0, 0)} b={at(Math.cos(a) * 10, Math.sin(a) * 10)} color={Config.C_WIND} w={3} />;
      });
      return (
        <g>
          <Line a={at(0, 0)} b={at(0, 12)} color={INK} w={2} />
          {blades}
          <circle cx={C} cy={C} r={2.5} fill={INK} />
        </g>
      );
    }
    case "solar": {
      const pts = [at(-10, 6), at(6, 6), at(10, -6), at(-6, -6)].map((p) => p.join(",")).join(" ");
      return (
        <g>
          <polygon points={pts} fill="#3d5a8a" />
          <Line a={at(-8, 0)} b={at(8, 0)} color="rgba(255,255,255,0.6)" w={1} round={false} />
          <Line a={at(-2, -6)} b={at(-2, 6)} color="rgba(255,255,255,0.6)" w={1} round={false} />
          <circle cx={C + 8} cy={C - 10} r={3} fill={Config.C_SOLAR} />
        </g>
      );
    }
    case "battery":
      return (
        <g>
          <rect x={C - 6} y={C - 9} width={12} height={19} fill={INK} />
          <rect x={C - 3} y={C - 11} width={6} height={2} fill={INK} />
          <rect x={C - 4} y={C - 1} width={8} height={9} fill={Config.C_STORAGE} />
        </g>
      );
    case "line":
    case "mid_line":
    case "big_line":
    case "cable": {
      const big = kind === "big_line";
      const mid = kind === "mid_line";
      return (
        <g>
          <Line a={at(-10, 6)} b={at(10, -6)} color={big ? Config.C_CABLE[0] : Config.C_STICK[1]} w={big ? 5 : mid ? 4.2 : 3} />
          {mid && <Line a={at(-10, 6)} b={at(10, -6)} color={Config.C_STICK[0]} w={1.6} />}
          <circle cx={C - 10} cy={C + 6} r={3.5} fill={INK} />
          <circle cx={C + 10} cy={C - 6} r={3.5} fill={INK} />
          {kind === "cable" && <Line a={at(-10, 6)} b={at(10, -6)} color={Config.C_DANGER} w={1.2} />}
        </g>
      );
    }
    case "hub": {
      const spokes = [0, 1, 2].map((k) => {
        const a = (k * Math.PI * 2) / 3 + 0.4;
        return <Line key={k} a={at(Math.cos(a) * 7, Math.sin(a) * 7)} b={at(Math.cos(a) * 13, Math.sin(a) * 13)} color={INK} w={2} />;
      });
      return (
        <g>
          <circle cx={C} cy={C} r={7} fill={INK} />
          <circle cx={C} cy={C} r={4} fill={Config.C_AMBER} />
          {spokes}
        </g>
      );
    }
    case "roof":
      return (
        <g>
          <polygon points={[at(-11, 0), at(0, -10), at(11, 0)].map((p) => p.join(",")).join(" ")} fill="#3d5a8a" />
          <rect x={C - 8} y={C} width={16} height={10} fill="#d9b07a" />
          <rect x={C - 2} y={C + 4} width={4} height={6} fill={INK} />
        </g>
      );
    case "select":
      return (
        <polygon points={[at(-6, -11), at(-6, 8), at(-1, 3), at(3, 11), at(6, 9.5), at(2, 2), at(8, 2)].map((p) => p.join(",")).join(" ")}
          fill="#fff8e6" stroke={INK} stroke-width={2} stroke-linejoin="round" />
      );
    case "coal":
      return (
        <g>
          <rect x={C - 11} y={C - 1} width={22} height={11} fill={Config.C_COAL} />
          <rect x={C + 3} y={C - 12} width={5} height={12} fill={INK} />
          <circle cx={C + 7} cy={C - 14} r={2.5} fill="#9a8f84" />
          <circle cx={C + 11} cy={C - 15} r={2} fill="#b5aca2" />
          <rect x={C - 8} y={C + 2} width={4} height={4} fill="#f2c66d" />
          <rect x={C - 1} y={C + 2} width={4} height={4} fill="#f2c66d" />
        </g>
      );
    case "gas":
      // LNG: a blue flame over a tank.
      return (
        <g>
          <rect x={C - 10} y={C + 3} width={20} height={8} rx={4} fill="#9aa8b5" />
          <path d={`M ${C} ${C - 13} C ${C + 7} ${C - 6} ${C + 8} ${C - 1} ${C} ${C + 3} C ${C - 8} ${C - 1} ${C - 6} ${C - 6} ${C} ${C - 13} Z`} fill={Config.C_GAS} />
          <path d={`M ${C} ${C - 6} C ${C + 3} ${C - 3} ${C + 3} ${C} ${C} ${C + 2} C ${C - 3} ${C} ${C - 3} ${C - 3} ${C} ${C - 6} Z`} fill="#bfe1ff" />
        </g>
      );
    case "h2":
      // Roadmap r3, Elektrolyseur: a tank with H₂ and a small drop.
      return (
        <g>
          <rect x={C - 11} y={C - 6} width={22} height={16} rx={6} fill={Config.C_H2} />
          <text x={C} y={C + 6} text-anchor="middle" font-size={10} font-weight={800} fill="#fff">H₂</text>
          <path d={`M ${C} ${C - 15} C ${C + 4} ${C - 10} ${C + 4} ${C - 8} ${C} ${C - 7} C ${C - 4} ${C - 8} ${C - 4} ${C - 10} ${C} ${C - 15} Z`} fill={Config.C_WIND} />
        </g>
      );
    case "demolish":
      return (
        <g>
          <Line a={at(-8, -8)} b={at(8, 8)} color={Config.C_DANGER} w={4} />
          <Line a={at(8, -8)} b={at(-8, 8)} color={Config.C_DANGER} w={4} />
        </g>
      );
    case "undo":
      return (
        <g fill="none" stroke={INK} stroke-width={2.5} stroke-linecap="round" stroke-linejoin="round">
          <path d={`M ${C - 8} ${C - 4} H ${C + 3} A 7 7 0 0 1 ${C + 3} ${C + 10} H ${C - 4}`} />
          <path d={`M ${C - 4} ${C - 9} L ${C - 9} ${C - 4} L ${C - 4} ${C + 1}`} />
        </g>
      );
    case "coin":
      return (
        <g>
          <circle cx={C} cy={C} r={10} fill="#c99a3c" />
          <circle cx={C} cy={C} r={7.5} fill="#e0b75a" />
          <Line a={at(-3, -4)} b={at(-3, 4)} color={INK} w={2} round={false} />
          <Line a={at(-5, -1)} b={at(2, -1)} color={INK} w={1.5} round={false} />
          <Line a={at(-5, 1.5)} b={at(2, 1.5)} color={INK} w={1.5} round={false} />
        </g>
      );
    case "eco":
      // A leaf: the green day badges.
      return (
        <g>
          <path d={`M ${C - 9} ${C + 9} C ${C - 10} ${C - 6}, ${C + 2} ${C - 11}, ${C + 10} ${C - 10} C ${C + 10} ${C + 2}, ${C + 1} ${C + 10}, ${C - 9} ${C + 9} Z`} fill={Config.C_GREEN} />
          <Line a={at(-9, 9)} b={at(4, -4)} color="#fff" w={1.6} />
        </g>
      );
    case "clock":
      return (
        <g>
          <circle cx={C} cy={C} r={10} fill="#fff8e6" stroke={INK} stroke-width={2} />
          <Line a={at(0, 0)} b={at(0, -6)} color={INK} w={2} />
          <Line a={at(0, 0)} b={at(5, 2)} color={INK} w={2} />
        </g>
      );
  }
  return null;
}

/** A badge: the family's picture on a bronze, silver or gold disc (tier 1..3),
 * or greyed out while not reached (tier 0). */
export function BadgeIcon({ icon, tier, size = 40 }: { icon: string; tier: number; size?: number }) {
  const fill = tier === 3 ? "#e8b923" : tier === 2 ? "#b9c0c8" : tier === 1 ? "#c58a4a" : "#e2d8c4";
  const edge = tier === 3 ? "#a37b0c" : tier === 2 ? "#7d858e" : tier === 1 ? "#8a5a2b" : "#c9bda5";
  return (
    <span class="style-badge" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      {tier > 0 && <span class="badge-art">
        <ArtSprite cell={["awards", 8 + Math.min(tier, 3)]} />
        <svg class="badge-art-icon" viewBox="0 0 32 32"><Shape kind={icon} /></svg>
      </span>}
      <svg class="badge-original" width={size} height={size} viewBox="0 0 32 32" style={{ overflow: "visible", opacity: tier === 0 ? 0.55 : 1 }}>
        <circle cx={C} cy={C} r={15.5} fill={fill} stroke={edge} stroke-width={1.5} />
        <circle cx={C} cy={C} r={12} fill="#fff8e6" fill-opacity={0.85} />
        <g transform={`translate(${C} ${C}) scale(0.62) translate(${-C} ${-C})`}>
          <Shape kind={icon} />
        </g>
      </svg>
    </span>
  );
}

/** Shape name of each tool's picture. */
const TOOL_SHAPES: Readonly<Record<Tool, string>> = {
  select: "select", line_small: "line", line_medium: "mid_line", line_big: "big_line", wind: "wind", solar: "solar",
  battery: "battery", hub: "hub", buerger_pv: "roof", coal: "coal", gas: "gas", electrolyser: "h2", demolish: "demolish",
};

type ArtCell = readonly ["map" | "states" | "symbols" | "cards" | "awards" | "countries", number];
const TOOL_ART: Readonly<Record<Tool | "undo", ArtCell>> = {
  select: ["symbols", 0], demolish: ["symbols", 1], undo: ["symbols", 2],
  line_small: ["states", 2], line_medium: ["states", 3], line_big: ["states", 4],
  wind: ["map", 9], solar: ["map", 11], battery: ["map", 5], hub: ["map", 6],
  buerger_pv: ["states", 0], coal: ["map", 2], gas: ["map", 3], electrolyser: ["map", 7],
};
const CARD_ART: Readonly<Record<string, ArtCell>> = {
  wind_research: ["cards", 0], solar_research: ["cards", 1], cables: ["cards", 2], superconductor: ["cards", 3],
  gas: ["cards", 4], r_gas: ["cards", 4], r_battery: ["cards", 5],
  deal_coal: ["cards", 6], deal_modules: ["cards", 7], deal_offshore: ["cards", 8],
  deal_lease: ["cards", 9], deal_gas: ["cards", 10], deal_permit: ["cards", 11],
};
const ICON_ART: Readonly<Record<string, ArtCell>> = {
  wind: ["map", 9], "wind+": ["symbols", 9], solar: ["map", 11], "solar+": ["cards", 1],
  battery: ["map", 5], line: ["states", 2], mid_line: ["states", 3], big_line: ["states", 4],
  cable: ["cards", 2], hub: ["map", 6], roof: ["states", 0], coal: ["map", 2],
  gas: ["map", 3], h2: ["map", 7], coin: ["states", 7], eco: ["symbols", 7], clock: ["symbols", 8],
};

const LINE_SHAPES: ReadonlySet<string> = new Set(["line", "mid_line", "big_line"]);

function ArtSprite({ cell }: { cell: ArtCell }) {
  const [sheet, index] = cell;
  return <span class="art-sprite" aria-hidden="true" style={{
    backgroundImage: `var(--art-${sheet})`,
    backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 50}%`,
  }} />;
}

const COUNTRY_CELLS: Readonly<Record<string, number>> = { de: 0, at: 1, dk: 2, fr: 3, it: 4, gb: 5, pl: 6, es: 10 };
const LOCK_CELL = 9;

export function CountryArt({ country, locked = false }: { country: string; locked?: boolean }) {
  const index = locked ? LOCK_CELL : COUNTRY_CELLS[country];
  return index === undefined ? null : <span class="country-art" aria-hidden="true"><ArtSprite cell={["countries", index]} /></span>;
}

/** A tool's picture (or "undo") for the phone tool bar, `size` CSS px. */
export function ToolIcon({ tool, size = 26 }: { tool: Tool | "undo"; size?: number }) {
  return (
    <span class={tool === "wind" ? "style-icon wind-art" : "style-icon"} style={{ width: size, height: size }} aria-hidden="true">
      {/* The sheets' cables are hair-thin at icon size: lines keep the drawn shape.
        * The wind cell holds the whole turbine, rotor on its hub (style_art.ts). */}
      {!tool.startsWith("line_") && <ArtSprite cell={TOOL_ART[tool]} />}
      <svg width={size} height={size} viewBox="0 0 32 32" style={{ overflow: "visible" }}>
        <Shape kind={tool === "undo" ? "undo" : TOOL_SHAPES[tool]} />
      </svg>
    </span>
  );
}

export function CardIcon({ icon, cardId }: { icon: string; cardId?: string }) {
  const plus = icon.endsWith("+");
  const kind = plus ? icon.slice(0, -1) : icon;
  // Lines keep the drawn shape: the sheets' cables are a hairline at this size.
  const art = (cardId ? CARD_ART[cardId] : undefined) ?? (LINE_SHAPES.has(icon) ? undefined : ICON_ART[icon]);
  return (
    <span class={icon === "wind" ? "style-icon card-art wind-art" : "style-icon card-art"} aria-hidden="true">
      {art && <ArtSprite cell={art} />}
      <svg width={32} height={32} viewBox="0 0 32 32" style={{ overflow: "visible" }}>
        <circle cx={C} cy={C} r={15} fill={Config.C_CARD_EDGE} fill-opacity={0.35} />
        <Shape kind={kind} />
        {plus && (
          <g>
            <circle cx={C + 11} cy={C + 11} r={6} fill={Config.C_GREEN} />
            <Line a={at(8, 11)} b={at(14, 11)} color="#fff" w={2} round={false} />
            <Line a={at(11, 8)} b={at(11, 14)} color="#fff" w={2} round={false} />
          </g>
        )}
      </svg>
    </span>
  );
}
