// The phone parts of the page (see layout.ts): the status strip (portrait) or
// status block (landscape), the tool bar / tool rail with big touch targets,
// the info bottom sheet over the map (portrait), and the statistics as a
// full-screen sheet. They show the same game state as the desktop panels and
// call the same GameApi methods; only the arrangement differs.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import * as Config from "../sim/config";
import { L } from "../i18n";
import type { GameApi, Tool } from "../game/api";
import { TOOLS, toolHelp, undoTip, windLevel } from "../game/hud_text";
import { BUTTON_TIP } from "../game/stats";
import type { Camera } from "../map/camera";
import { gameDaylight } from "../map/weather";
import { formatFixed, roundi } from "../sim/gdmath";
import { ToolIcon } from "./card_icon";
import { clockText, dayText, toolStock } from "./format";
import { Dial, Meter, PriceMeter, ResearchChip, tooDear } from "./left_panel";
import { InfoCard, StatsPanel, UnseenDot } from "./right_column";
import * as T from "./texts";

/** Short tool names under the icons (the full name is in the tooltip). */
export const SHORT_TOOL_NAMES: Readonly<Record<Tool, string>> = {
  select: L("Auswahl", "Select"),
  line_small: L("Trasse", "Line"),
  line_medium: L("Mittel", "Middle"),
  line_big: L("HGÜ", "HVDC"),
  wind: "Wind",
  solar: "Solar",
  battery: L("Speicher", "Storage"),
  hub: L("Umspann.", "Subst."),
  buerger_pv: L("Bürger-PV", "Roof PV"),
  coal: L("Kohle", "Coal"),
  gas: "Gas",
  electrolyser: L("H₂", "H₂"),
  demolish: L("Abriss", "Demolish"),
};

// --- Status ------------------------------------------------------------------------------

function StatsIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden="true">
      <rect x={2} y={10} width={4} height={8} rx={1} fill="currentColor" />
      <rect x={8} y={4} width={4} height={14} rx={1} fill="currentColor" />
      <rect x={14} y={7} width={4} height={11} rx={1} fill="currentColor" />
    </svg>
  );
}

/** A cup: the achievements (play-test 4: their own button at the top). */
function CupIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5 3h10v4a5 5 0 0 1-10 0z" fill="currentColor" />
      <path d="M5 4.5H2.5a2.5 2.5 0 0 0 2.6 3.2M15 4.5h2.5a2.5 2.5 0 0 1-2.6 3.2" fill="none" stroke="currentColor" stroke-width={1.5} />
      <rect x={9} y={11} width={2} height={4} fill="currentColor" />
      <rect x={6} y={15} width={8} height={2.5} rx={1} fill="currentColor" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden="true">
      {[4, 10, 16].map((y) => (
        <rect key={y} x={2} y={y - 1.25} width={16} height={2.5} rx={1.25} fill="currentColor" />
      ))}
    </svg>
  );
}

/** "Wind 31 %" in its colour over twelve tiny bars (the next 12 hours). */
function WindMini({ game }: { game: GameApi }) {
  const sim = game.sim;
  const now = sim !== null ? sim.wind() : 0.5;
  const lv = windLevel(now);
  const bars: number[] = [];
  if (sim !== null) for (let i = 0; i < 12; i++) bars.push(sim.windAt(sim.hourTotal + i));
  const lull = sim !== null ? sim.lullText() : "";
  return (
    <div class="ph-wind" data-tip={lull !== "" ? T.lullTip(sim!) : T.TIP_WEATHER_PHONE}>
      {lull !== "" ? <span class="lull">{lull.replace(L("Dunkelflaute", "Dark lull"), L("Flaute", "Lull"))}</span> : <span style={{ color: lv.color }}>{`Wind ${roundi(now * 100)} %`}</span>}
      <svg width={48} height={9} viewBox="0 0 48 9" aria-hidden="true">
        {bars.map((v, i) => {
          const h = Math.max(1.5, v * 9);
          return <rect key={i} x={i * 4} y={9 - h} width={3} height={h} fill={windLevel(v).color} fill-opacity={i === 0 ? 1 : 0.6} />;
        })}
      </svg>
    </div>
  );
}

function DayClock({ game, long }: { game: GameApi; long: boolean }) {
  const sim = game.sim;
  const hour = sim !== null ? sim.hourOfDay() : Config.START_HOUR;
  const sun = sim !== null ? sim.sun() : 1.0;
  const clock = clockText(hour, sun);
  return (
    <div class="ph-day" data-tip={T.TIP_DAY}>
      <Dial light={gameDaylight(hour)} size={30} />
      <div class="ph-day-text">
        <h2>{dayText(sim !== null ? sim.day() : 1)}</h2>
        <div class="ph-clock">{long ? clock : clock.split(" · ")[0]}</div>
      </div>
      {sim !== null && <ResearchChip sim={sim} />}
    </div>
  );
}

function Speeds({ game, which }: { game: GameApi; which: readonly number[] }) {
  return (
    <div class="ph-speed">
      {which.map((i) => (
        <button key={i} class={game.speed === i ? "btn on" : "btn"} data-tip={T.SPEED_TIPS[i]} onClick={() => game.selectSpeed(i)}>
          {T.SPEED_LABELS[i]}
        </button>
      ))}
    </div>
  );
}

function Meters({ game }: { game: GameApi }) {
  const sim = game.sim;
  return (
    <div class="ph-meters">
      <Meter name="CO₂" share={sim !== null ? sim.co2Share() : 0} color={Config.C_COAL} tip={T.TIP_CO2} />
      <Meter name={L("Öko", "Green")} share={sim !== null ? sim.greenShareShown() : 0} color={Config.C_GREEN} tip={T.TIP_ECO} corridor />
      <PriceMeter sim={sim} />
    </div>
  );
}

function MenuButtons({ game }: { game: GameApi }) {
  const inGame = game.sim !== null;
  return (
    <div class="ph-menu">
      <button class={game.statsOpen ? "btn icon on" : "btn icon"} disabled={!inGame} data-tip={BUTTON_TIP} aria-label={L("Statistik", "Stats")} aria-pressed={game.statsOpen}
        onClick={() => game.setStatsOpen(!game.statsOpen)}>
        <StatsIcon />
      </button>
      <button class="btn icon" disabled={!inGame} data-tip={T.TOP_TIPS.achievements} aria-label={L("Erfolge", "Achievements")}
        onClick={() => game.showOverlay({ kind: "achievements", back: "game" })}>
        <CupIcon />
        <UnseenDot n={game.unseenAchievements()} />
      </button>
      <button class="btn icon" disabled={!inGame} data-tip={T.TOP_TIPS.menu} aria-label={L("Menü", "Menu")} onClick={() => game.openMenu()}>
        <MenuIcon />
      </button>
    </div>
  );
}

/** Portrait: two rows over the map. */
export function StatusStrip({ game }: { game: GameApi }) {
  return (
    <div class="ph-status strip">
      <div class="ph-row">
        <DayClock game={game} long={false} />
        <Speeds game={game} which={[0, 2, 3]} />
      </div>
      <div class="ph-row">
        <Meters game={game} />
        <WindMini game={game} />
        <MenuButtons game={game} />
      </div>
    </div>
  );
}

/** Landscape: a block at the top of the right column. */
export function StatusBlock({ game }: { game: GameApi }) {
  return (
    <div class="ph-status block">
      <div class="ph-row">
        <DayClock game={game} long />
        <MenuButtons game={game} />
      </div>
      <Speeds game={game} which={[0, 1, 2, 3]} />
      <div class="ph-row">
        <Meters game={game} />
        <WindMini game={game} />
      </div>
    </div>
  );
}

// --- Tools -------------------------------------------------------------------------------

/** The build tools as big touch targets, plus undo: a bar (portrait) or a rail (landscape). */
export function ToolBar({ game, rail }: { game: GameApi; rail: boolean }) {
  const sim = game.sim;
  const undoLabel = sim !== null ? game.undoLabel() : "";
  return (
    <div class={rail ? "toolbar rail" : "toolbar"}>
      <div class="tb-scroll">
        {TOOLS.map((t) => {
          const stock = toolStock(sim, t.key);
          const on = game.tool === t.id;
          const help = toolHelp(t.id);
          const badge = stock.count >= 0 ? `×${stock.count}` : "";
          return (
            <button key={t.id} class={`tb-tool${on ? " on" : ""}${stock.empty ? " empty" : ""}${tooDear(sim, t.key) ? " dear" : ""}`} data-tip={`${help.title}\n${help.text}`} aria-label={t.label} aria-pressed={on}
              data-tool={t.id} onClick={() => game.selectTool(t.id)}>
              <ToolIcon tool={t.id} />
              <span class="tb-name">{SHORT_TOOL_NAMES[t.id]}</span>
              {badge !== "" && <span class="tb-badge">{badge}</span>}
            </button>
          );
        })}
        {/* Play-test 4/5: line trades, one button per step; scroll with the tools. */}
        {game.lineTrades().map((kind) => {
          const tt = T.tradeText(kind);
          return (
            <button key={kind} class="tb-tool tb-trade" data-tip={tt.tip} aria-label={tt.aria} onClick={() => game.tradeLines(kind)}>
              <ToolIcon tool={tt.tool} />
              <span class="tb-name">{tt.short}</span>
              <span class="tb-badge">{Config.LINE_TRADES[kind].n}→{Config.LINE_TRADES[kind].get ?? 1}</span>
            </button>
          );
        })}
      </div>
      <button class="tb-tool tb-undo" disabled={undoLabel === ""} data-tip={undoTip(undoLabel)} aria-label={L("Zurück", "Undo")} onClick={() => game.undo()}>
        <ToolIcon tool="undo" />
        <span class="tb-name">{L("Zurück", "Undo")}</span>
      </button>
    </div>
  );
}

// --- Info bottom sheet (portrait) ---------------------------------------------------------

/** Tools whose help already opened the sheet once (per page). */
const helpShown = new Set<Tool>();

/** True when the info card shows the current tool's help, not a picked place. */
export function showsToolHelp(game: GameApi): boolean {
  return game.view.selectedNode === -1 && game.info.title === toolHelp(game.tool).title;
}

/** Design position the sheet must not cover: the picked place, or null. */
function pickedSpot(game: GameApi): [number, number] | null {
  const sim = game.sim;
  if (sim === null) return null;
  const n = sim.nodes.get(game.view.selectedNode);
  if (n !== undefined) return [n.pos.x, n.pos.y];
  const l = sim.lines.get(game.view.infoLine);
  if (l !== undefined && !showsToolHelp(game)) {
    const a = sim.nodes.get(l.a);
    const b = sim.nodes.get(l.b);
    if (a !== undefined && b !== undefined) return [(a.pos.x + b.pos.x) / 2, (a.pos.y + b.pos.y) / 2];
  }
  return null;
}

/** Eases the camera lift to `target` (CSS px) in a fifth of a second. */
function useLiftTween(): (cam: Camera, target: number, done?: () => void) => void {
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (cam, target, done) => {
    cancelAnimationFrame(raf.current);
    const from = cam.lift;
    if (Math.abs(target - from) < 0.5) {
      cam.setLift(target);
      done?.();
      return;
    }
    const t0 = performance.now();
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / 200);
      cam.setLift(from + (target - from) * (1 - (1 - k) * (1 - k)));
      if (k < 1) raf.current = requestAnimationFrame(step);
      else done?.();
    };
    raf.current = requestAnimationFrame(step);
  };
}

/** The info card as a sheet at the bottom of the map: it opens when a place
 * is picked (and for a tool's help the first time the tool is chosen), and
 * the map is lifted so the picked place stays in sight above it. */
export function InfoSheet({ game }: { game: GameApi }) {
  const info = game.info;
  const help = showsToolHelp(game);
  const node = game.view.selectedNode;
  const key = `${node}|${node === -1 && !help ? game.view.infoLine : -1}|${info.title}`;
  const [open, setOpen] = useState(false);
  const lastKey = useRef(key);
  const sheet = useRef<HTMLDivElement>(null);
  const tween = useLiftTween();
  // Gone (rotated to landscape, game over): the map is not lifted any more.
  useEffect(
    () => () => {
      game.view.camera?.setInsetBottom(0);
    },
    [],
  );

  // A new pick opens the sheet; back to a tool's help closes it, unless
  // the tool is chosen for the first time.
  useEffect(() => {
    if (key === lastKey.current) return;
    lastKey.current = key;
    if (info.title === "" || game.sim === null) return setOpen(false);
    // Moving: the sheet steps aside, the next tap on the map is the new spot.
    if (game.moving !== -1) return setOpen(false);
    if (!help) return setOpen(true);
    if (game.tool !== "select" && !helpShown.has(game.tool)) {
      helpShown.add(game.tool);
      return setOpen(true);
    }
    setOpen(false);
  }, [key]);

  // Keep the camera told how much of the canvas the sheet covers.
  const spot = pickedSpot(game);
  const spotKey = spot === null ? "" : `${spot[0]},${spot[1]}`;
  useLayoutEffect(() => {
    const cam = game.view.camera;
    if (cam === null) return;
    const el = sheet.current;
    if (!open || el === null) {
      tween(cam, 0, () => cam.setInsetBottom(0));
      return;
    }
    const fit = (): void => {
      cam.setInsetBottom(el.offsetHeight);
      const s = pickedSpot(game);
      tween(cam, s !== null ? cam.liftFor(s[0], s[1]) : cam.lift);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, spotKey]);

  if (info.title === "" || game.sim === null) return null;
  if (!open) {
    // Nothing picked and the plain select tool: nothing worth a button.
    if (help && game.tool === "select") return null;
    return (
      <button class="sheet-peek" onClick={() => setOpen(true)} aria-label={`Info: ${info.title}`}>
        <span class="sheet-peek-i">i</span>
        <span class="sheet-peek-title">{info.title}</span>
      </button>
    );
  }
  return (
    <div class="sheet" ref={sheet} role="region" aria-label={info.title}>
      <button class="sheet-handle" onClick={() => setOpen(false)} aria-label={L("Info schließen", "Close info")}>
        <span class="sheet-grip" />
        <span class="sheet-x">×</span>
      </button>
      <div class="sheet-body">
        <InfoCard info={info} width={Math.min(420, window.innerWidth) - 44} bare onAction={() => game.infoAction()} />
      </div>
    </div>
  );
}

// --- Statistics as a full-screen sheet ------------------------------------------------------

export function StatsSheet({ game, refresh }: { game: GameApi; refresh: number }) {
  const close = (): void => game.setStatsOpen(false);
  return (
    <div class="ov phone-stats" role="dialog" aria-modal="true" aria-label={L("Statistik", "Stats")}>
      <div class="ps-head">
        <h1>{L("Statistik", "Stats")}</h1>
        <button class="btn big" onClick={close}>
          {L("Schließen", "Close")}
        </button>
      </div>
      <StatsPanel game={game} refresh={refresh} onPicked={close} />
    </div>
  );
}
