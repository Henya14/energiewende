// Top bar over the map (balance_bar.gd): supply against demand for the whole
// country right now and what is left unused. Title with the status and the
// "?" help toggle, zone labels, the bar with the demand wedge, the legend.
// Compact (phones): status and demand in one line, the bar, and the legend
// wrapping onto a second line when needed; no title, no zone labels.
import { useEffect, useRef, useState } from "preact/hooks";
import type { Sim } from "../sim/sim";
import { L } from "../i18n";
import { type BalanceValues, HELP_LINES, TIP_DEMAND, TIP_HELP, TIP_UNUSED, balanceValues, tipGeneral, title, status } from "../game/balance";
import { layoutBalance } from "./balance_layout";
import { measureText } from "./measure";
import { shortPlaces } from "../map/shortage";
import { barStats } from "../game/stats";

const STORAGE_TITLE = L("Speicher", "Storage");

const GREEN_TITLE = L("Ökostrom", "Green power");
const CO2_TITLE = L("CO₂-Budget", "CO₂ budget");

const ZERO: BalanceValues = { green: 0, wind: 0, solar: 0, imported: 0, storage: 0, coal: 0, nuclear: 0, missing: 0, demand: 0, coalReserve: 0, gas: 0, gasReserve: 0, curtailed: 0, h2: 0 };

function Wedge({ x }: { x: number }) {
  return (
    <svg class="bb-wedge" style={{ left: `${x}px` }} width={12} height={19} viewBox="0 0 12 19" aria-hidden="true">
      <polygon points="7.5,18 2,1 13,1" fill="rgba(20,13,8,0.3)" />
      <polygon points="6,16 1,0 11,0" fill="#2d2620" />
      <polygon points="6,13 3,1 7,1" fill="#54483c" />
    </svg>
  );
}

export function BalanceBar({ sim, helpOpen, setHelpOpen, compact = false, onShow, details, setDetails }: { sim: Sim | null; helpOpen: boolean; setHelpOpen: (on: boolean) => void; compact?: boolean; onShow?: () => void; details: boolean; setDetails: (on: boolean) => void }) {
  const inner = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(540);
  useEffect(() => {
    const el = inner.current;
    if (el === null) return;
    const read = (): void => setWidth(Math.max(40, el.clientWidth));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [compact, details]);

  const v = sim !== null ? balanceValues(sim) : ZERO;
  const short = sim !== null && v.missing > 0.05 ? shortPlaces(sim) : [];
  const st = status(v, short);
  // "Zeigen": select the place that lacks most power (again: the next one).
  const showButton = short.length > 0 && onShow !== undefined && (
    <button class="bb-show" data-tip={short.length > 1 ? L("Zeigt die Orte nacheinander", "Shows the places one by one") : L("Zeigt den Ort auf der Karte", "Shows the place on the map")}
      onClick={(e) => {
        e.stopPropagation();
        onShow();
      }}>
      {L("Zeigen ›", "Show ›")}
    </button>
  );
  const lay = layoutBalance(v, width, measureText);
  const helpButton = (
    <button class={helpOpen ? "bb-help on" : "bb-help"} data-tip={helpOpen ? "" : TIP_HELP} aria-label={L("Hilfe zur Leiste", "Help for the bar")} aria-expanded={helpOpen}
      onClick={(e) => {
        e.stopPropagation();
        setHelpOpen(!helpOpen);
      }}>
      {helpOpen ? "×" : "?"}
    </button>
  );
  const helpBox = helpOpen && (
    <div class="bb-helpbox" data-tip="">
      {HELP_LINES.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
    </div>
  );
  // Folded (the default): is there enough power, and the bar. Open: what the
  // colours mean, export, curtailed power and so on. Stays as the player left it.
  const foldButton = sim !== null && (
    <button class={details ? "bb-fold on" : "bb-fold"} aria-expanded={details} data-tip={details ? L("Weniger zeigen", "Show less") : L("Woher der Strom kommt, Speicher, Export und mehr. Bleibt offen, bis du es zuklappst.", "Where the power comes from, storage, export and more. Stays open until you fold it.")}
      onClick={(e) => {
        e.stopPropagation();
        setDetails(!details);
      }}>
      {L("Details", "Details")} {details ? "▴" : "▾"}
    </button>
  );
  // Green share and CO₂ stand above already (key_stats.tsx).
  const stats = sim !== null ? barStats(sim).filter((r) => r.title !== GREEN_TITLE && r.title !== CO2_TITLE) : null;
  const week = stats !== null && (
    <div class="bb-stats" data-tip={L("Die Woche bisher (mehr unter Statistik)", "The week so far (more under Stats)")}>
      {stats.map((r) => (
        <span key={r.title} class={r.alert ? "alert" : undefined} data-tip={r.title === STORAGE_TITLE ? r.sub : undefined}>
          {r.title} <b>{r.value}</b>
        </span>
      ))}
    </div>
  );
  if (compact || !details) {
    return (
      <div class="bbar compact" data-tip={tipGeneral()} onClick={() => helpOpen && setHelpOpen(false)}>
        <div class="bbc-top">
          <span class="bb-status" style={{ color: st.color }}>
            {st.text}
          </span>
          {showButton}
          {/* Short of power, the status needs the room (it names the GW). */}
          {v.missing <= 0.05 && (
            <span class="bbc-demand" data-tip={TIP_DEMAND}>
              {lay.demand.text}
            </span>
          )}
          {foldButton}
          {helpButton}
        </div>
        <div class="bbc-bar" ref={inner}>
          <div class="bb-track">
            {lay.segments.map((s, i) => (
              <div key={i} class={s.hatch ? "bb-seg hatch" : "bb-seg"} style={{ left: `${s.x}px`, width: `${s.w}px`, backgroundColor: s.color }} data-tip={s.tip} />
            ))}
          </div>
          <Wedge x={lay.dx} />
        </div>
        {details && <div class="bbc-legend">
          {lay.legend.map((it, i) => (
            <span key={i} class={`bb-legend ${it.tone}`} style={{ color: it.tone === "danger" ? "var(--danger)" : it.tone === "soft" ? "var(--ink-soft)" : undefined }} data-tip={it.tip}>
              <span class={it.hatch ? "swatch hatch" : "swatch"} style={{ backgroundColor: it.color }} />
              {it.text}
            </span>
          ))}
        </div>}
        {details && week}
        {helpBox}
      </div>
    );
  }
  return (
    <div class={stats !== null ? "bbar with-stats" : "bbar"} data-tip={tipGeneral()} onClick={() => helpOpen && setHelpOpen(false)}>
      <div class="bb-title">
        {/* Short of power, the status needs the room (it names place and GW). */}
        {v.missing <= 0.05 && <h3>{title()}</h3>}
        {v.missing <= 0.05 && <span class="bb-dot">·</span>}
        <span class="bb-status" style={{ color: st.color }}>
          {st.text}
        </span>
        {showButton}
      </div>
      {foldButton}
      {helpButton}
      <div class="bb-inner" ref={inner}>
        <div class="bb-zone" style={{ left: 0, width: `${lay.dx}px` }} data-tip={TIP_DEMAND} />
        <span class="bb-zone-label demand" style={{ left: `${lay.demand.x - 4}px` }} data-tip={TIP_DEMAND}>
          {lay.demand.text}
        </span>
        {lay.unused !== null && (
          <>
            <div class="bb-zone" style={{ left: `${lay.dx}px`, width: `${width - lay.dx}px` }} data-tip={TIP_UNUSED} />
            <span class="bb-zone-label unused" style={{ left: `${lay.unused.x - 4}px` }} data-tip={TIP_UNUSED}>
              {lay.unused.text}
            </span>
          </>
        )}
        <div class="bb-track">
          {lay.segments.map((s, i) => (
            <div key={i} class={s.hatch ? "bb-seg hatch" : "bb-seg"} style={{ left: `${s.x}px`, width: `${s.w}px`, backgroundColor: s.color }} data-tip={s.tip} />
          ))}
        </div>
        <Wedge x={lay.dx} />
        {lay.legend.map((it, i) => (
          <span key={i} class={`bb-legend ${it.tone}`} style={{ left: `${it.x}px`, color: it.tone === "danger" ? "var(--danger)" : it.tone === "soft" ? "var(--ink-soft)" : undefined }} data-tip={it.tip}>
            <span class={it.hatch ? "swatch hatch" : "swatch"} style={{ backgroundColor: it.color }} />
            {it.text}
          </span>
        ))}
      </div>
      {week}
      {helpBox}
    </div>
  );
}
