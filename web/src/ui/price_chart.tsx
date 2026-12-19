// The Strompreis over the next 24 hours, in the info card of the tool in hand
// (Sven, 2026-12-19: "room for a wind farm from about 14:00" should be visible).
// Not in the left panel: there it pushed the last build tools out of view on a
// laptop.
import type { GameApi } from "../game/api";
import { TOOLS, toolHelp } from "../game/hud_text";
import { L } from "../i18n";
import * as Config from "../sim/config";
import type { Sim } from "../sim/sim";

/** What the price shows need from the sim. */
export type PriceSim = Pick<Sim, "classicRules" | "price" | "priceRoom" | "priceFall" | "priceAhead" | "priceUp">;

/** First full hour from now (0: now) at which `ct` fit under the limit, or -1
 * when not within 24 hours. */
export function fitsIn(ahead: readonly number[], ct: number): number {
  return ahead.findIndex((p) => p + ct <= Config.PRICE_MAX + Config.PRICE_ROUND);
}

export function fitsText(name: string, at: number): string {
  if (at === 0) return L(`${name} passt jetzt`, `${name} fits now`);
  if (at < 0) return L(`${name} passt erst nach über 24 h`, `${name} fits in over 24 h`);
  return L(`${name} passt in etwa ${at} h`, `${name} fits in about ${at} h`);
}

/** The price if nothing more is built, the limit, and from when `ct` fit. */
export function PriceForecast({ sim, name, ct, width, height = 52 }: { sim: PriceSim; name: string; ct: number; width: number; height?: number }) {
  const ahead = sim.priceAhead();
  const at = fitsIn(ahead, ct);
  const top = 14; // room for the words
  const base = height - 12; // room for the hour marks
  const high = Math.max(Config.PRICE_MAX + 1.0, ahead[0]);
  const x = (i: number): number => (i / (ahead.length - 1)) * width;
  const y = (p: number): number => top + ((high - p) / (high - Config.PRICE_BASE)) * (base - top - 1.5);
  const pts = ahead.map((p, i) => `${x(i)},${y(p)}`).join(" ");
  const label = L(`Strompreis: ${fitsText(name, at)}`, `Power price: ${fitsText(name, at)}`);
  return (
    <div data-tip={L(`Strompreis der nächsten 24 Stunden, wenn du nichts mehr baust. Gestrichelt: die Obergrenze. Grün: hier passt es (${name}, +${Config.ctText(ct)} ct).`, `The power price over the next 24 hours if you build nothing more. Dashed: the limit. Green: here it fits (${name}, +${Config.ctText(ct)} ct).`)}>
      <svg class="forecast" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <text x={1} y={9} font-size={10} font-weight={700} fill={Config.C_INK_SOFT}>{label}</text>
        {at >= 0 && <rect x={x(at)} y={top} width={width - x(at)} height={base - top} fill={Config.C_GREEN} fill-opacity={0.16} />}
        <polygon points={`0,${base} ${pts} ${width},${base}`} fill={Config.C_AMBER} fill-opacity={0.22} />
        <line x1={0} y1={y(Config.PRICE_MAX)} x2={width} y2={y(Config.PRICE_MAX)} stroke={Config.C_DANGER} stroke-width={1} stroke-dasharray="4 3" />
        <polyline points={pts} fill="none" stroke={Config.C_AMBER} stroke-width={2} stroke-linejoin="round" />
        {at > 0 && <line x1={x(at)} y1={top} x2={x(at)} y2={base} stroke={Config.C_GREEN} stroke-width={1.8} />}
        {[0, 6, 12, 18].map((i) => (
          <text key={i} x={x(i) + 1} y={height - 1.5} font-size={9} font-weight={700} fill={Config.C_INK_SOFT}>
            {i === 0 ? L("jetzt", "now") : `+${i} h`}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** The chart for the tool in hand; with none in hand, for a wind farm. Nothing
 * while a place or line is picked, and nothing for tools the price never stops. */
export function ToolPrice({ game, width }: { game: GameApi; width: number }) {
  const sim = game.sim;
  if (sim === null || sim.classicRules || game.view.selectedNode !== -1 || game.info.title !== toolHelp(game.tool).title) return null;
  const tool = TOOLS.find((t) => t.id === (game.tool === "select" ? "wind" : game.tool));
  if (tool === undefined || !(tool.key in Config.PRICE_CT) || Config.PRICE_ALWAYS.has(tool.key)) return null;
  return <PriceForecast sim={sim} name={tool.label} ct={Config.PRICE_CT[tool.key]} width={width} />;
}
