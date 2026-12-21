// The country card, the dark-lull card, the "?" that opens them again, and the
// notice over the map (game/briefing.ts has the texts and the rules).
import { L } from "../i18n";
import type { GameApi, Overlay } from "../game/api";
import { countryBrief, lullLead, lullPoints, lullPrepare, type BriefingPoint, type BriefingTopic } from "../game/briefing";
import * as Config from "../sim/config";
import { countryById } from "../sim/countries";
import { CountryArt, ToolIcon } from "./card_icon";
import { Sheet, SheetTabs } from "./overlays";

function Points({ head, list }: { head?: string; list: readonly BriefingPoint[] }) {
  return (
    <section class="brief-part">
      {head !== undefined && <div class="section-head">{head}</div>}
      <ul class="brief-list">
        {list.map((p) => (
          <li key={p.text}>
            <ToolIcon tool={p.icon} size={28} />
            <span>{p.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The week as seven columns: how much wind and sun a day brings. */
function WeekPicture() {
  const w = 56;
  return (
    <svg class="brief-week" viewBox={`0 0 ${Config.DAYS_TO_WIN * w} 92`} role="img" aria-label={L(`Wind und Sonne je Tag: an Tag ${Config.LULL_DAY} fast nichts`, `Wind and sun per day: almost none on day ${Config.LULL_DAY}`)}>
      {Array.from({ length: Config.DAYS_TO_WIN }, (_, i) => {
        const day = i + 1;
        const lull = day === Config.LULL_DAY;
        const dip = Config.WIND_DIPS.some((d) => d.day === day);
        const h = lull ? 9 : dip ? 38 : 56;
        return (
          <g key={day} transform={`translate(${i * w} 0)`}>
            {lull && <rect class="lull-day" x={2} y={0} width={w - 4} height={92} rx={8} />}
            <rect class={lull ? "brief-bar low" : "brief-bar"} x={12} y={68 - h} width={w - 24} height={h} rx={4} />
            <text x={w / 2} y={84} text-anchor="middle">{L(`Tag ${day}`, `Day ${day}`)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function BriefingSheet({ game, o }: { game: GameApi; o: Extract<Overlay, { kind: "briefing" }> }) {
  const sim = game.sim;
  const c = sim === null ? null : countryById(sim.country);
  if (sim === null || c === null) return null;
  const card = o.topic === "country" ? c.id : "lull";
  const brief = countryBrief(c.id);
  const show = (topic: BriefingTopic): void => game.showOverlay({ kind: "briefing", topic, back: "game" });
  return (
    <Sheet title={o.topic === "country" ? `${c.name}: ${c.ruleTitle}` : L("Die Dunkelflaute", "The dark lull")} width={520}>
      <div class="brief-head">
        <SheetTabs tabs={[["country", c.name], ["lull", L("Dunkelflaute", "Dark lull")]]} on={o.topic} pick={show} />
        {o.topic === "country" && <CountryArt country={c.id} />}
      </div>
      {o.topic === "country" ? (
        <>
          <Points head={L("DAS IST HIER ANDERS", "WHAT IS DIFFERENT HERE")} list={brief.different} />
          <Points head={L("DARAUF ACHTEN", "WATCH OUT FOR")} list={brief.watch} />
        </>
      ) : (
        <>
          <p class="ov-body">{lullLead()}</p>
          <figure class="brief-figure">
            <figcaption class="section-head">{L("WIND UND SONNE IN DER WOCHE (SKIZZE)", "WIND AND SUN IN THE WEEK (SKETCH)")}</figcaption>
            <WeekPicture />
          </figure>
          <Points list={lullPoints(sim)} />
          <p class="brief-do">{lullPrepare()}</p>
        </>
      )}
      <label class="brief-again">
        <input type="checkbox" checked={game.briefingHidden(card)} onChange={(e) => game.setBriefingHidden(card, e.currentTarget.checked)} />
        {o.topic === "country" ? L(`Für ${c.name} nicht mehr zeigen`, `Don't show again for ${c.name}`) : L("Nicht mehr zeigen", "Don't show again")}
      </label>
      <div class="ov-row">
        {sim.state === "running" && (
          <button class="btn big" onClick={() => game.startTour(1)}>
            {L("Rundgang zeigen", "Show the tour")}
          </button>
        )}
        <button class="btn big on" onClick={() => game.escape()}>
          {L("Los geht's", "Let's go")}
        </button>
      </div>
    </Sheet>
  );
}

/** "?": opens the cards again at any time. */
export function BriefingButton({ game, phone = false }: { game: GameApi; phone?: boolean }) {
  if (game.sim === null || game.sim.classicRules) return null;
  const tip = L("Was ist in diesem Land anders? Und was ist die Dunkelflaute? (pausiert das Spiel)", "What is different in this country? And what is the dark lull? (pauses the game)");
  return (
    <button class={phone ? "btn icon brief-icon" : "bb-help brief-q"} data-tip={tip} aria-label={L("Hilfe zu diesem Land", "Help for this country")}
      onClick={() => game.showOverlay({ kind: "briefing", topic: "country", back: "game" })}>
      ?
    </button>
  );
}

/** The notice at the top of the map: a sentence, perhaps a button, and "×". */
export function NoticeBanner({ game }: { game: GameApi }) {
  const n = game.notice;
  if (n === null) return null;
  return (
    <div class="move-banner notice" role="status">
      <span>{n.text}</span>
      {n.action !== undefined && (
        <button class="btn on" onClick={() => game.noticeAction()}>
          {n.action.label}
        </button>
      )}
      <button class="btn notice-x" aria-label={L("Hinweis schließen", "Close notice")} onClick={() => game.closeNotice()}>
        ×
      </button>
    </div>
  );
}
