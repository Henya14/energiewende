// The left panel (hud.gd _build_left and refresh): title, mode, day dial and
// clock, wind strip and forecast, speed buttons, CO₂ and Öko meters,
// the build tools with their stock, and the key hints.
import * as Config from "../sim/config";
import type { GameApi } from "../game/api";
import { L } from "../i18n";
import { TOOLS, toolHelp, undoTip, windForecast, windLevel } from "../game/hud_text";
import { gameDaylight } from "../map/weather";
import { roundi } from "../sim/gdmath";
import { clockText, dayText, dialLook, pct, toolStock } from "./format";
import * as T from "./texts";
import * as Geo from "../sim/geo";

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
export function WindStrip({ now, hours }: { now: number; hours: readonly number[] }) {
  const lv = windLevel(now);
  // 6 px per hour (Godot: 7) so "Wind schwach · 25 %" fits beside the bars.
  const step = 6;
  const w = hours.length * step + 1;
  return (
    <div class="windstrip" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", height: 22 }}>
      <span style={{ color: lv.color, fontWeight: 800, fontSize: 12.5, lineHeight: "18px", whiteSpace: "nowrap" }}>{L(`Wind ${lv.word} · ${roundi(now * 100)} %`, `Wind: ${lv.word} · ${roundi(now * 100)} %`)}</span>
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

export function Meter(props: { name: string; share: number; color: string; tip: string; corridor?: boolean }) {
  const v = Math.min(1, Math.max(0, props.share));
  return (
    <div class="meter" data-tip={props.tip}>
      <span class="meter-name">{props.name}</span>
      <div class="meter-bar">
        {props.corridor && <div class="meter-band" style={{ left: `${Config.ECO_LOW * 100}%`, width: `${(Config.ECO_HIGH - Config.ECO_LOW) * 100}%` }} />}
        <div class="meter-fill" style={{ width: `${v * 100}%`, background: props.color }} />
        {props.corridor && [Config.ECO_LOW, Config.ECO_HIGH].map((x) => <div key={x} class="meter-mark" style={{ left: `${x * 100}%` }} />)}
      </div>
      <span class="meter-value">{pct(props.share)}</span>
    </div>
  );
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

export function LeftPanel({ game }: { game: GameApi }) {
  const sim = game.sim;
  const hour = sim !== null ? sim.hourOfDay() : Config.START_HOUR;
  const sun = sim !== null ? sim.sun() : 1.0;
  const wind = sim !== null ? sim.wind() : 0.5;
  const hours: number[] = [];
  if (sim !== null) for (let i = 0; i < 12; i++) hours.push(sim.windAt(sim.hourTotal + i));
  const later = sim !== null ? sim.windAt(sim.hourTotal + Config.WIND_FORECAST_HOURS) : wind;
  const undoLabel = sim !== null ? game.undoLabel() : "";

  return (
    <div class="card left-panel">
      <h1>Energiewende</h1>
      <div class="lp-mode" data-tip={T.TIP_MODE}>
        {sim === null ? " " : `${Geo.country().name} · ${Geo.country().ruleTitle}`}
      </div>
      <div class="lp-day" data-tip={T.TIP_DAY}>
        <Dial light={gameDaylight(hour)} />
        <div class="lp-day-text">
          <h2>{dayText(sim !== null ? sim.day() : 1)}</h2>
          <div class="lp-clock">{clockText(hour, sun)}</div>
        </div>
      </div>
      <div data-tip={T.TIP_WEATHER}>
        <WindStrip now={wind} hours={hours} />
      </div>
      <div class="lp-weather" data-tip={T.TIP_WEATHER}>
        {L(`Sonne ${roundi(sun * 100)} %  ·  ${windForecast(wind, later)}`, `Sun ${roundi(sun * 100)} %  ·  ${windForecast(wind, later)}`)}
      </div>
      {sim !== null && sim.lullText() !== "" && (
        <div class="lull" data-tip={T.TIP_LULL}>
          {sim.lullText()}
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
      <Meter name={L("Öko", "Green")} share={sim !== null ? sim.dayGreenShare() : 0} color={Config.C_GREEN} tip={T.TIP_ECO} corridor />
      <div class="lp-build">
        <span class="section-head">{L("BAUEN", "BUILD")}</span>
        <button class="btn" data-tip={T.TRADE_TIP} onClick={() => game.tradeLines()}>
          {T.TRADE_LABEL}
        </button>
        <button class="btn" disabled={undoLabel === ""} data-tip={undoTip(undoLabel)} onClick={() => game.undo()}>
          {L("Zurück (Z)", "Undo (Z)")}
        </button>
      </div>
      <div class="tools">
        {TOOLS.map((t) => {
          const stock = toolStock(sim, t.key);
          const on = game.tool === t.id;
          const help = toolHelp(t.id);
          return (
            <button key={t.id} class={`tool${on ? " on" : ""}${stock.empty ? " empty" : ""}`} data-tip={L(`${help.title} (Taste ${t.shortcut})\n${help.text}`, `${help.title} (key ${t.shortcut})\n${help.text}`)}
              onClick={() => game.selectTool(t.id)}>
              <span class="keydot">{t.shortcut}</span>
              <span class="tool-name">{t.label}</span>
              <Chips count={stock.count} />
            </button>
          );
        })}
      </div>
      <div class="lp-hint">{T.KEY_HINT}</div>
    </div>
  );
}
