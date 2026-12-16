// Roadmap 10, Tagesrückblick: the finished day on the evening card. Stacked
// supply per hour against the demand line, shortages in red, wasted green
// power faded on top, and the problem hour marked with one tip.
import { reviewDay } from "../game/day_review";
import { L } from "../i18n";
import * as Config from "../sim/config";
import type { DayLog } from "../sim/sim";

const LAYERS: { key: keyof DayLog; color: string; de: string; en: string }[] = [
  { key: "green", color: Config.C_GREEN, de: "Ökostrom", en: "Green" },
  { key: "storage", color: Config.C_STORAGE, de: "Speicher", en: "Storage" },
  { key: "import", color: Config.C_IMPORT, de: "Import", en: "Import" },
  { key: "nuclear", color: Config.C_NUCLEAR, de: "Atom", en: "Nuclear" },
  { key: "gas", color: Config.C_GAS, de: "Gas", en: "Gas" },
  // Roadmap r3: hydrogen burned in gas plants, green and CO₂-free.
  { key: "h2", color: Config.C_H2, de: "Wasserstoff", en: "Hydrogen" },
  { key: "coal", color: Config.C_COAL, de: "Kohle", en: "Coal" },
];

const NONE: readonly number[] = new Array<number>(24).fill(0.0);

/** One row of the log; a save from before a row existed reads as empty. */
function row(log: DayLog, key: keyof DayLog): readonly number[] {
  return log[key] ?? NONE;
}

/** The layers with something in them, in drawing order (legend). */
export function shownLayers(log: DayLog): typeof LAYERS {
  return LAYERS.filter((l) => row(log, l.key).some((v) => v > 0.05));
}

export function DayReviewCard({ log, width }: { log: DayLog; width: number }) {
  const review = reviewDay(log);
  // Drawn at its real size, so the 10 px labels stay readable on a phone.
  const room = typeof window === "undefined" ? width : Math.min(width, window.innerWidth - 64);
  const W = Math.max(240, room);
  const H = 92;
  const top = 10; // room above the bars for the marked hour
  const base = H - 16;
  // Hours the day ran (day 1 starts at 7:00): the chart shows only those.
  const first = log.demand.findIndex((d) => d > 0.0);
  const from = first < 0 ? 0 : first;
  const hours = 24 - from;
  const step = W / hours;
  let max = 0.1;
  for (let h = from; h < 24; h++) {
    let supply = 0.0;
    for (const l of LAYERS) supply += row(log, l.key)[h];
    max = Math.max(max, log.demand[h], supply + log.curtailed[h]);
  }
  const y = (v: number) => base - (v / max) * (base - top);
  const shown = shownLayers(log);
  const rects = [];
  for (let h = from; h < 24; h++) {
    const x = (h - from) * step;
    let acc = 0.0;
    for (const l of LAYERS) {
      const v = row(log, l.key)[h];
      if (v <= 0.0005) continue;
      rects.push(<rect key={`${l.key}${h}`} x={x + 0.5} y={y(acc + v)} width={step - 1} height={y(acc) - y(acc + v)} fill={l.color} />);
      acc += v;
    }
    if (log.curtailed[h] > 0.05) {
      rects.push(<rect key={`c${h}`} x={x + 0.5} y={y(acc + log.curtailed[h])} width={step - 1} height={y(acc) - y(acc + log.curtailed[h])} fill={Config.C_GREEN} fill-opacity={0.25} />);
    }
    if (log.unserved[h] > 0.05) {
      const d = log.demand[h];
      rects.push(<rect key={`u${h}`} x={x + 0.5} y={y(d)} width={step - 1} height={y(d - log.unserved[h]) - y(d)} fill={Config.C_DANGER} />);
    }
  }
  const demand = [];
  for (let h = from; h < 24; h++) demand.push(`${(h - from) * step},${y(log.demand[h])} ${(h - from + 1) * step},${y(log.demand[h])}`);
  const mark = review.hour >= from ? (review.hour - from + 0.5) * step : -1;
  const bad = review.kind === "stuck" || review.kind === "short_night" || review.kind === "short_day";
  return (
    <div class="day-review">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: "100%" }} role="img" aria-label={L("Der Tag Stunde für Stunde: Erzeugung gegen Bedarf", "The day hour by hour: supply against demand")}>
        {mark >= 0 && <rect x={mark - step / 2 - 1} y={top - 4} width={step + 2} height={base - top + 4} rx={3} fill={bad ? Config.C_DANGER : Config.C_AMBER} fill-opacity={0.16} />}
        {rects}
        <polyline points={demand.join(" ")} fill="none" stroke={Config.C_INK} stroke-width={1.6} />
        <line x1={0} y1={base + 0.5} x2={W} y2={base + 0.5} stroke={Config.C_INK_SOFT} stroke-opacity={0.5} />
        {[...new Set([from, 0, 6, 12, 18].filter((h) => h >= from && (h === from || h - from >= 3)))].map((h) => (
          <text key={h} x={(h - from) * step + 1} y={H - 3} font-size={10} font-weight={700} fill={Config.C_INK_SOFT}>
            {L(`${h} Uhr`, `${h}:00`)}
          </text>
        ))}
      </svg>
      <div class="day-review-legend">
        {shown.map((l) => (
          <span key={l.key}>
            <i style={{ background: l.color }} />
            {L(l.de, l.en)}
          </span>
        ))}
        <span>
          <i style={{ background: Config.C_INK, height: "2px" }} />
          {L("Bedarf", "Demand")}
        </span>
        {log.unserved.some((v) => v > 0.05) && (
          <span>
            <i style={{ background: Config.C_DANGER }} />
            {L("fehlte", "missing")}
          </span>
        )}
        {log.curtailed.some((v) => v > 0.05) && (
          <span>
            <i style={{ background: Config.C_GREEN, opacity: 0.3 }} />
            {L("verpufft", "wasted")}
          </span>
        )}
      </div>
      <div class={bad ? "day-review-tip bad" : "day-review-tip"}>{review.text}</div>
    </div>
  );
}
