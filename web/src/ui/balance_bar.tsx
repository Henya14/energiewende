// Top bar over the map (balance_bar.gd): supply against demand for the whole
// country right now and what is left unused. Title with the status and the
// "?" help toggle, zone labels, the bar with the demand wedge, the legend.
import { useEffect, useRef, useState } from "preact/hooks";
import type { Sim } from "../sim/sim";
import { type BalanceValues, HELP_LINES, TIP_DEMAND, TIP_GENERAL, TIP_HELP, TIP_UNUSED, TITLE, balanceValues, status } from "../game/balance";
import { layoutBalance } from "./balance_layout";
import { measureText } from "./measure";

const ZERO: BalanceValues = { green: 0, wind: 0, solar: 0, imported: 0, storage: 0, coal: 0, missing: 0, demand: 0, coalReserve: 0, curtailed: 0 };

function Wedge({ x }: { x: number }) {
  return (
    <svg class="bb-wedge" style={{ left: `${x}px` }} width={12} height={19} viewBox="0 0 12 19" aria-hidden="true">
      <polygon points="7.5,18 2,1 13,1" fill="rgba(20,13,8,0.3)" />
      <polygon points="6,16 1,0 11,0" fill="#2d2620" />
      <polygon points="6,13 3,1 7,1" fill="#54483c" />
    </svg>
  );
}

export function BalanceBar({ sim, helpOpen, setHelpOpen }: { sim: Sim | null; helpOpen: boolean; setHelpOpen: (on: boolean) => void }) {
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
  }, []);

  const v = sim !== null ? balanceValues(sim) : ZERO;
  const st = status(v);
  const lay = layoutBalance(v, width, measureText);
  return (
    <div class="bbar" data-tip={TIP_GENERAL} onClick={() => helpOpen && setHelpOpen(false)}>
      <div class="bb-title">
        <h3>{TITLE}</h3>
        <span class="bb-dot">·</span>
        <span class="bb-status" style={{ color: st.color }}>
          {st.text}
        </span>
      </div>
      <button class={helpOpen ? "bb-help on" : "bb-help"} data-tip={helpOpen ? "" : TIP_HELP}
        onClick={(e) => {
          e.stopPropagation();
          setHelpOpen(!helpOpen);
        }}>
        {helpOpen ? "×" : "?"}
      </button>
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
      {helpOpen && (
        <div class="bb-helpbox" data-tip="">
          {HELP_LINES.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}
    </div>
  );
}
