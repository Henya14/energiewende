// The left panel (hud.gd _build_left and refresh): title, mode, day dial and
// clock, wind strip and forecast, speed buttons, CO₂ and Öko meters,
// the build tools with their stock, and the key hints.
import * as Config from "../sim/config";
import type { GameApi } from "../game/api";
import { L } from "../i18n";
import { TOOLS, toolHelp, undoTip, windLevel } from "../game/hud_text";
import { gameDaylight } from "../map/weather";
import { roundi } from "../sim/gdmath";
import { clockText, dayText, dialLook, pct, toolStock } from "./format";
import * as T from "./texts";
import * as Geo from "../sim/geo";
import * as Rules from "../sim/rules";
import { incidentText, incidentTip } from "../sim/incidents";
import { dateText } from "../game/daily";

/** Day/night dial (hud.gd Dial): the sky follows the light, the sun sinks and the moon rises. */
export function Dial({ light, size = 46 }: { light: number; size?: number }) {
  const s = size;
  const c = s / 2;
  const r = s / 2 - 2;
  const look = dialLook(light);
  const rays: preact.JSX.Element[] = [];
  if (look.sun !== null && look.sun.rays > 0) {
    const sy = c + look.sun.dy * r;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      rays.push(
        <line key={i} x1={c + Math.cos(a) * r * 0.5} y1={sy + Math.sin(a) * r * 0.5} x2={c + Math.cos(a) * r * 0.72} y2={sy + Math.sin(a) * r * 0.72}
          stroke="#ffe08a" stroke-opacity={look.sun.rays} stroke-width={(2 * s) / 46} stroke-linecap="round" />,
      );
    }
  }
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true" style={{ overflow: "visible" }}>
      <defs>
        <clipPath id="ew-dial-clip">
          <circle cx={c} cy={c} r={r} />
        </clipPath>
      </defs>
      <circle cx={c} cy={c + (3 * s) / 46} r={r} fill={look.deep} />
      <circle cx={c} cy={c} r={r} fill={look.sky} />
      <circle cx={c - r * 0.25} cy={c - r * 0.3} r={r * 0.6} fill="rgba(255,255,255,0.06)" />
      <g clip-path="url(#ew-dial-clip)">
        {rays}
        {look.sun !== null && <circle cx={c} cy={c + look.sun.dy * r} r={r * 0.36} fill={look.sun.color} />}
        {look.moon !== null && (
          <g opacity={look.moon.alpha}>
            <circle cx={c} cy={c + look.moon.dy * r} r={r * 0.45} fill="#f6dc8c" />
            <circle cx={c + r * 0.25} cy={c + look.moon.dy * r - r * 0.2} r={r * 0.4} fill={look.moon.sky} />
          </g>
        )}
      </g>
    </svg>
  );
}

/** "Wind stark · 70 %" and twelve small bars for the next 12 hours (hud.gd WindStrip). */
export function WindStrip({ now, hours, sun }: { now: number; hours: readonly number[]; sun?: number }) {
  const lv = windLevel(now);
  // 6 px per hour (Godot: 7) so "Wind schwach · 25 %" fits beside the bars.
  const step = 6;
  const w = hours.length * step + 1;
  return (
    <div class="windstrip" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", height: 22 }}>
      <span style={{ color: lv.color, fontWeight: 800, fontSize: 12.5, lineHeight: "18px", whiteSpace: "nowrap" }}>
        {L(`Wind ${lv.word} · ${roundi(now * 100)} %`, `Wind: ${lv.word} · ${roundi(now * 100)} %`)}
        {sun !== undefined && <span class="lp-sun">{L(` · Sonne ${roundi(sun * 100)} %`, ` · Sun ${roundi(sun * 100)} %`)}</span>}
      </span>
      {hours.length > 0 && (
        <svg width={w} height={22} viewBox={`0 0 ${w} 22`} aria-hidden="true">
          {hours.map((v, i) => {
            const h = Math.max(2.0, v * 18.0);
            return <rect key={i} x={1 + i * step} y={19 - h} width={4.5} height={h} fill={windLevel(v).color} fill-opacity={i === 0 ? 1 : 0.6} />;
          })}
          <line x1={0} y1={20.5} x2={w} y2={20.5} stroke={Config.C_INK_SOFT} stroke-opacity={0.5} stroke-width={1} />
        </svg>
      )}
    </div>
  );
}

/** One hour of the forecast: wind 0..1, sun 0..1, inside the Dunkelflaute. */
export interface ForecastHour {
  wind: number;
  sun: number;
  lull: boolean;
}

/** The next 24 hours of wind and sun (the weather is fixed by the seed, so this
 * is exact). Roadmap 5: storage and reserves need planning, and the
 * Dunkelflaute was only a line of text. */
export function forecast(sim: { windAt(h: number): number; sunAtHour(h: number): number; inLull(h: number): boolean; hourTotal: number }): ForecastHour[] {
  const out: ForecastHour[] = [];
  for (let i = 0; i < 24; i++) {
    const h = Math.floor(sim.hourTotal) + i;
    out.push({ wind: sim.windAt(h), sun: sim.sunAtHour(h + 0.5), lull: sim.inLull(h) });
  }
  return out;
}

export function Forecast({ hours, width = 214, height = 40 }: { hours: readonly ForecastHour[]; width?: number; height?: number }) {
  if (hours.length === 0) return null;
  const top = 2;
  const base = height - 12; // room for the hour marks
  const span = base - top;
  const step = width / hours.length;
  const sunPts = hours.map((hr, i) => `${(i + 0.5) * step},${base - hr.sun * span}`);
  const area = `0,${base} ${sunPts.join(" ")} ${width},${base}`;
  return (
    <svg class="forecast" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label={L("Wetter der nächsten 24 Stunden", "Weather for the next 24 hours")}>
      {hours.map((hr, i) =>
        hr.lull ? <rect key={`l${i}`} x={i * step} y={top} width={step + 0.5} height={span} fill={Config.C_INK_SOFT} fill-opacity={0.22} /> : null,
      )}
      <polygon points={area} fill={Config.C_SOLAR} fill-opacity={0.22} />
      {hours.map((hr, i) => {
        const h = Math.max(1.5, hr.wind * span);
        return <rect key={i} x={i * step + 1} y={base - h} width={Math.max(2, step - 2.5)} height={h} rx={1} fill={Config.C_WIND} fill-opacity={i === 0 ? 1 : 0.75} />;
      })}
      <polyline points={sunPts.join(" ")} fill="none" stroke={Config.C_SOLAR} stroke-width={2} stroke-linejoin="round" />
      <line x1={0} y1={base + 0.5} x2={width} y2={base + 0.5} stroke={Config.C_INK_SOFT} stroke-opacity={0.5} stroke-width={1} />
      {[0, 6, 12, 18].map((i) => (
        <text key={i} x={i * step + 1} y={height - 1.5} font-size={9} font-weight={700} fill={Config.C_INK_SOFT}>
          {i === 0 ? L("jetzt", "now") : `+${i} h`}
        </text>
      ))}
    </svg>
  );
}

export interface DemandHour {
  homes: number;
  industry: number;
}

/** Sven, 2026-12-18: "next to wind and sun a preview of the demand". The next
 * 24 hours of the areas on the map now (sim.demandAtHour). */
export function demandForecast(sim: { demandAtHour(h: number): DemandHour; hourTotal: number }): DemandHour[] {
  return Array.from({ length: 24 }, (_, i) => sim.demandAtHour(sim.hourTotal + i));
}

export function DemandForecast({ hours, width = 214, height = 34 }: { hours: readonly DemandHour[]; width?: number; height?: number }) {
  const total = hours.map((x) => x.homes + x.industry);
  const max = Math.max(...total);
  if (!(max > 0)) return null;
  const top = 11; // room for the words
  const span = height - top;
  const step = width / hours.length;
  const y = (v: number) => height - (v / max) * span;
  const peak = total.indexOf(max);
  const label = L(`Bedarf: jetzt ${Math.round(total[0])}, höchstens ${Math.round(max)} GW`, `Demand: now ${Math.round(total[0])}, at most ${Math.round(max)} GW`);
  return (
    <svg class="forecast demand-forecast" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <text x={1} y={8} font-size={9} font-weight={700} fill={Config.C_INK_SOFT}>{label}</text>
      {hours.map((hr, i) => (
        <g key={i} fill-opacity={i === 0 || i === peak ? 1 : 0.7}>
          <rect x={i * step + 1} y={y(hr.industry)} width={Math.max(2, step - 2)} height={height - y(hr.industry)} fill={Config.C_INK_SOFT} />
          <rect x={i * step + 1} y={y(total[i])} width={Math.max(2, step - 2)} height={y(hr.industry) - y(total[i])} fill={i === peak ? Config.C_DANGER : Config.C_AMBER} />
        </g>
      ))}
    </svg>
  );
}

export function Meter(props: { name: string; share: number; color: string; tip: string; corridor?: boolean; value?: string; unit?: string }) {
  const v = Math.min(1, Math.max(0, props.share));
  return (
    <div class="meter" data-tip={props.tip}>
      <span class="meter-name">{props.name}</span>
      <div class="meter-bar">
        {props.corridor && <div class="meter-band" style={{ left: `${Config.ECO_LOW * 100}%`, width: `${(Config.ECO_HIGH - Config.ECO_LOW) * 100}%` }} />}
        <div class="meter-fill" style={{ width: `${v * 100}%`, background: props.color }} />
        {props.corridor && [Config.ECO_LOW, Config.ECO_HIGH].map((x) => <div key={x} class="meter-mark" style={{ left: `${x * 100}%` }} />)}
      </div>
      <span class={props.unit !== undefined ? "meter-value wide" : "meter-value"}>
        {props.value ?? pct(props.share)}
        {props.unit !== undefined && <span class="meter-unit">{props.unit}</span>}
      </span>
    </div>
  );
}

/** What is researched today, and how far it is. */
export function ResearchChip({ sim }: { sim: { research: string; researchShare(): number } }) {
  const goal = Config.RESEARCH.find((r) => r.id === sim.research);
  if (goal === undefined) return null;
  return (
    <div class="lp-research" data-tip={L(`Forschung: ${goal.title}. Heute Abend ist sie fertig, dann entscheidest du, was du daraus machst.`, `Research: ${goal.title}. It is done this evening, then you decide what to make of it.`)}>
      <span>{L("Forschung", "Research")}</span>
      <div class="meter-bar">
        <div class="meter-fill" style={{ width: `${sim.researchShare() * 100}%`, background: Config.C_STORAGE }} />
      </div>
    </div>
  );
}

/** The Strompreis: the bar runs from the base price to the limit. */
export function PriceMeter({ sim }: { sim: { classicRules: boolean; price(): number; priceRoom(): number; priceFall(): number } | null }) {
  if (sim === null || sim.classicRules) return null;
  const share = (sim.price() - Config.PRICE_BASE) / (Config.PRICE_MAX - Config.PRICE_BASE);
  return <Meter name={L("Preis", "Price")} share={share} color={sim.priceRoom() < 2.5 ? Config.C_DANGER : Config.C_AMBER} tip={`${L(`Fällt gerade um ${Config.ctText(sim.priceFall())} ct pro Stunde.`, `Falling by ${Config.ctText(sim.priceFall())} ct per hour right now.`)}\n\n${T.TIP_PRICE}`} value={`${Config.ctText(sim.price())} ct`} unit="/kWh" />;
}

/** "+5 ct" on a tool; "" where nothing is added. */
export function toolCt(sim: { classicRules: boolean } | null, key: string): string {
  const ct = sim === null || sim.classicRules ? 0 : Config.PRICE_CT[key] ?? 0;
  return ct > 0 ? `+${Config.ctText(ct)}` : "";
}

/** True when the price has no room left for this tool now. */
export function tooDear(sim: { classicRules: boolean; priceOf(key: string): number; priceBlocked(ct: number): string } | null, key: string): boolean {
  return sim !== null && !sim.classicRules && key in Config.PRICE_CT && sim.priceBlocked(sim.priceOf(key)) !== "";
}

/** A wooden coin and "×n" (hud.gd Chips). */
function Chips({ count }: { count: number }) {
  if (count < 0) return <span class="chips" />;
  return (
    <span class={count > 0 ? "chips" : "chips zero"}>
      <svg width={20} height={16} viewBox="0 0 20 16" aria-hidden="true">
        {count > 0 ? (
          <g>
            <ellipse cx={10} cy={11} rx={9} ry={6} fill="rgba(0,0,0,0.25)" />
            <ellipse cx={10} cy={10} rx={9} ry={6} fill={Config.C_CHIP_SIDE} />
            <ellipse cx={10} cy={7} rx={9} ry={6} fill={Config.C_CHIP} />
            <ellipse cx={10} cy={7} rx={6} ry={3.8} fill="none" stroke="rgba(255,255,255,0.25)" stroke-width={1} />
          </g>
        ) : (
          <ellipse cx={10} cy={8} rx={8.5} ry={5.5} fill="none" stroke="#c4b391" stroke-width={1.5} />
        )}
      </svg>
      {`×${count}`}
    </span>
  );
}

/** Roadmap r3: the H₂ meter shows once the player has an Elektrolyseur (built or in stock). */
export function showH2(sim: { classicRules: boolean; h2Stored: number; inventory: Record<string, number>; nodes: Map<number, { kind: number }> }): boolean {
  if (sim.classicRules) return false;
  if (sim.h2Stored > 0.0 || (sim.inventory.electrolyser ?? 0) > 0) return true;
  for (const n of sim.nodes.values()) if (n.kind === Config.Kind.ELECTROLYSER) return true;
  return false;
}

export function h2Tip(stored: number, capGwh: number): string {
  const now = Math.round(stored);
  const cap = Math.round(capGwh);
  return L(
    `Wasserstoff im ganzen Land: ${now} von ${cap} GWh.\nElektrolyseure machen ihn aus Ökostrom, der sonst abgeregelt würde.\nGaskraftwerke verbrennen ihn zuerst: ohne CO₂ und als Ökostrom.`,
    `Hydrogen in the whole country: ${now} of ${cap} GWh.\nElectrolysers make it from green power that would be curtailed.\nGas plants burn it first: CO₂-free and counted as green power.`,
  );
}

export function LeftPanel({ game }: { game: GameApi }) {
  const sim = game.sim;
  const hour = sim !== null ? sim.hourOfDay() : Config.START_HOUR;
  const sun = sim !== null ? sim.sun() : 1.0;
  const wind = sim !== null ? sim.wind() : 0.5;
  const undoLabel = sim !== null ? game.undoLabel() : "";

  return (
    <div class="card left-panel">
      <h1>Energiewende</h1>
      <div class="lp-mode" data-tip={T.TIP_MODE}>
        {sim === null ? " " : `${Geo.country().name} · ${Geo.country().ruleTitle}`}
        {/* Roadmap r7: a daily-challenge game says so where the country is named. */}
        {sim !== null && sim.dailyDate !== "" && (
          <span class="daily-tag" data-tip={L("Heute für alle dieselbe Karte und dasselbe Wetter. Dein bestes Ergebnis von heute zählt.", "The same map and weather for everyone today. Your best result of the day counts.")}>
            {L(`Herausforderung ${dateText(sim.dailyDate)}`, `Challenge ${dateText(sim.dailyDate)}`)}
          </span>
        )}
      </div>
      <div class="lp-day" data-tip={T.TIP_DAY}>
        <Dial light={gameDaylight(hour)} />
        <div class="lp-day-text">
          <h2>{dayText(sim !== null ? sim.day() : 1)}</h2>
          <div class="lp-clock">{clockText(hour, sun)}</div>
        </div>
        {sim !== null && <ResearchChip sim={sim} />}
      </div>
      <div data-tip={T.TIP_WEATHER}>
        {/* Wind and sun now in one line; the 24-hour chart shows what comes (roadmap 5). */}
        <WindStrip now={wind} hours={[]} sun={sun} />
        {sim !== null && <Forecast hours={forecast(sim)} />}
        {sim !== null && <DemandForecast hours={demandForecast(sim)} />}
      </div>
      {sim !== null && sim.lullText() !== "" && (
        <div class="lull" data-tip={T.lullTip(sim!)}>
          {sim.lullText()}
        </div>
      )}
      {/* Roadmap r1: announced and running incidents (storm, outage, demand peak). */}
      {sim !== null && incidentText(sim) !== "" && (
        <div class="incident" data-tip={`${incidentText(sim)}\n\n${incidentTip()}`}>
          {incidentText(sim)}
        </div>
      )}
      <div class="lp-speed">
        {T.SPEED_LABELS.map((label, i) => (
          <button key={label} class={game.speed === i ? "btn on" : "btn"} data-tip={T.SPEED_TIPS[i]} onClick={() => game.selectSpeed(i)}>
            {label}
          </button>
        ))}
      </div>
      <div style={{ height: 2 }} />
      <Meter name="CO₂" share={sim !== null ? sim.co2Share() : 0} color={Config.C_COAL} tip={T.TIP_CO2} />
      <Meter name={L("Öko", "Green")} share={sim !== null ? sim.greenShareShown() : 0} color={Config.C_GREEN} tip={T.TIP_ECO} corridor />
      {sim !== null && showH2(sim) && <Meter name="H₂" share={sim.h2Stored / Rules.h2Cap(sim)} color={Config.C_H2} tip={h2Tip(sim.h2Stored, Rules.h2Cap(sim))} />}
      <PriceMeter sim={sim} />
      <div class="lp-build">
        <span class="section-head">{L("BAUEN", "BUILD")}</span>
        <button class="btn" disabled={undoLabel === ""} data-tip={undoTip(undoLabel)} onClick={() => game.undo()}>
          {L("Zurück (Z)", "Undo (Z)")}
        </button>
      </div>
      {/* Play-test 5: two trades no longer fit next to BAUEN; their own row.
          Sven step 1 added the trade-backs: two per row (Henrik: four in one
          row were cut off), the trade up left, the trade back right. */}
      <div class="lp-trades">
        {sortTrades(game.lineTrades()).map((kind) => {
          const tt = T.tradeText(kind);
          return (
            <button key={kind} class="btn trade" disabled={(sim?.inventory[Config.LINE_TRADES[kind].from] ?? 0) < Config.LINE_TRADES[kind].n} data-tip={tt.tip} aria-label={tt.aria} onClick={() => game.tradeLines(kind)}>
              <TradeSide size={Config.LINE_TRADES[kind].from} n={Config.LINE_TRADES[kind].n} />
              <span class="trade-arrow" aria-hidden="true">→</span>
              <TradeSide size={Config.LINE_TRADES[kind].to} n={Config.LINE_TRADES[kind].get ?? 1} />
            </button>
          );
        })}
      </div>
      <div class="tools">
        {TOOLS.map((t) => {
          const stock = toolStock(sim, t.key);
          const on = game.tool === t.id;
          const help = toolHelp(t.id);
          return (
            <button key={t.id} class={`tool${on ? " on" : ""}${stock.empty ? " empty" : ""}${tooDear(sim, t.key) ? " dear" : ""}`} data-tip={L(`${help.title} (Taste ${t.shortcut})\n${help.text}`, `${help.title} (key ${t.shortcut})\n${help.text}`)}
              onClick={() => game.selectTool(t.id)}>
              <span class="keydot">{t.shortcut}</span>
              <span class="tool-name">{t.label}</span>
              {toolCt(sim, t.key) !== "" && <span class="tool-ct">{toolCt(sim, t.key)}</span>}
              <Chips count={stock.count} />
            </button>
          );
        })}
      </div>
      <div class="lp-hint">{T.KEY_HINT}</div>
    </div>
  );
}

/** One side of a trade button: the lines drawn as thick as they carry, with
 * the short name (Sven, 2026-12-17: "the trade buttons need polish"). */
function TradeSide({ size, n }: { size: string; n: number }) {
  const w = size === "line_big" ? 5 : size === "line_medium" ? 3.5 : 2;
  const name = size === "line_big" ? L("HGÜ", "HVDC") : size === "line_medium" ? L("mittel", "middle") : L("klein", "small");
  return (
    <span class="trade-side">
      <svg width={26} height={14} viewBox="0 0 26 14" aria-hidden="true">
        {Array.from({ length: n }, (_, i) => (
          <line key={i} x1={3} x2={23} y1={n === 1 ? 7 : 3.5 + i * 7} y2={n === 1 ? 7 : 3.5 + i * 7} stroke="currentColor" stroke-width={w} stroke-linecap="round" />
        ))}
      </svg>
      <small>{`${n} ${name}`}</small>
    </span>
  );
}

/** Pairs side by side: small⇄middle, then middle⇄HVDC. */
const TRADE_ORDER: readonly string[] = ["small_medium", "medium_small", "medium_big", "big_medium", "small_big"];
function sortTrades<T extends string>(kinds: readonly T[]): T[] {
  return [...kinds].sort((a, b) => TRADE_ORDER.indexOf(a) - TRADE_ORDER.indexOf(b));
}
