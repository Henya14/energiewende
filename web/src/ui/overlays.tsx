// Modal cards over the map (hud.gd show_start, show_upgrades, show_confirm,
// show_end; menu.gd _show_menu, show_achievements, show_credits;
// feedback.gd open). Every button calls the game; the game decides what
// comes next (GameApi.overlay).
import { L, lang, switchLang } from "../i18n";
import { DayReviewCard, LAYERS } from "./day_review";
import { weekDays, weekRows } from "../game/stats";
import { KeyStats } from "./key_stats";
import { demandForecast } from "./left_panel";
import type { Sim } from "../sim/sim";
import { Fragment, type ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import * as Config from "../sim/config";
import type { FeedbackStatus, GameApi, Overlay } from "../game/api";
import type { HighscoreEntry } from "../game/highscores";
import { CREDITS } from "../game/credits";
import { NEWS, type NewsEntry } from "../game/news";
import * as FB from "../game/feedback";
import * as Stats from "../game/telemetry";
import { CARD_ICONS, cardText, cardTitle, ecoSummary, ecoSummaryColor, fitFontSize, upgradeHeads } from "../game/hud_text";
import { TourSheet } from "./tour";
import { BriefingSheet } from "./briefing";
import { BalancePicture } from "./balance_picture";
import { BadgeIcon, CardIcon, CountryArt } from "./card_icon";
import { measureText } from "./measure";
import { achievementsInPlay, badgeFamilies, eveningRewardText, waitingRewardText } from "../game/achievements";
import { countryById } from "../sim/countries";
import { DAILY_PER_DATE, copyText, countryName, dailyChallenge, dateText, localDateKey } from "../game/daily";
import { FINALE_COUNTRY, campaignComplete, countriesInOrder, countryCode, countryLocked, lockTexts, starText, thresholdText, thresholdsFor, type CampaignState } from "../game/campaign";
import { FinaleSheet } from "./finale";
import { startBonusRule, startBonusText } from "../sim/start_bonus";
import { ShareButton, SharedBar } from "./share";
import { StylesSheet } from "./style_picker";
import { CardScroll } from "./scroll_more";

/** Overlay card: dim layer, centred card with heading and body (hud.gd _open_overlay). */
export function Sheet(props: { title: string; body?: string; width: number; children?: ComponentChildren }) {
  return (
    <div class="ov" role="dialog" aria-modal="true" aria-label={props.title}>
      <div class="ov-center">
        <div class="ov-card" style={{ width: `${props.width}px` }}>
          <h1>{props.title}</h1>
          <CardScroll>
            {props.body !== undefined && props.body !== "" && <p class="ov-body">{props.body}</p>}
            {props.children}
          </CardScroll>
        </div>
      </div>
    </div>
  );
}

/** Font size of a card title so its widest word fits (hud.gd _wrap_words). */
export function titleSize(text: string, width: number, base = 17, min = 12): number {
  return fitFontSize((w, s) => measureText(w, s, 750, true), text, width, base, min);
}

export function textSize(text: string, width: number, base = 12, min = 10): number {
  return fitFontSize((w, s) => measureText(w, s, 700), text, width, base, min);
}

/** Inner text width of one of `n` cards in a row of an overlay `width` wide. */
export function cardTextWidth(width: number, n: number, gap = 12): number {
  const row = width - 52; // the overlay card's padding
  return (row - gap * Math.max(0, n - 1)) / Math.max(1, n) - 30; // the pick card's padding and border
}

/** A big clickable card: title, text, optional icon (hud.gd _card). The icon
 * always sits in the lower right corner, next to the catch of a deal, so
 * every card in a row looks the same (Henrik, 2026-12-16). */
function Pick(props: { title: string; text: string; catchText?: string; onClick: () => void; on?: boolean; icon?: string; cardId?: string; minHeight?: number; textWidth?: number }) {
  const tw = props.textWidth ?? 0;
  const ts = tw > 0 ? titleSize(props.title, tw) : 17;
  const ds = tw > 0 ? textSize(props.text, tw) : 12;
  const foot = props.icon !== undefined || props.catchText !== undefined;
  return (
    <button class={props.on ? "pick on" : "pick"} style={props.minHeight ? { minHeight: `${props.minHeight}px` } : undefined} onClick={props.onClick} aria-pressed={props.on}>
      <span class="pick-title" style={ts !== 17 ? { fontSize: `${ts}px` } : undefined}>
        {props.title}
      </span>
      <span class="pick-text" style={ds !== 12 ? { fontSize: `${ds}px` } : undefined}>
        {props.text}
      </span>
      {foot && (
        <span class="pick-foot">
          {props.catchText !== undefined ? (
            <span class="pick-catch">
              {L("Haken", "Catch")}: {props.catchText}
            </span>
          ) : (
            <span />
          )}
          {props.icon !== undefined && <CardIcon icon={props.icon} cardId={props.cardId} />}
        </span>
      )}
    </button>
  );
}

function BackButton({ onClick, label = L("Zurück", "Back") }: { onClick: () => void; label?: string }) {
  return (
    <button class="btn big" onClick={onClick}>
      {label}
    </button>
  );
}

/** DE / EN: stores the choice and reloads (the game is saved first). */
function LangButton({ game }: { game: GameApi }) {
  const other = lang() === "de" ? "en" : "de";
  return (
    <button class="btn big" lang={other} data-tip={other === "en" ? "Switch to English" : "Auf Deutsch umschalten"} onClick={() => switchLang(other, () => { if (game.sim !== null) game.saveNow(); })}>
      {other === "en" ? "English" : "Deutsch"}
    </button>
  );
}

/** Play statistics on/off (telemetry.ts); hidden where the game has none. */
function StatsButton({ game }: { game: GameApi }) {
  if (game.statsConsent === undefined || game.setStatsConsent === undefined) return null;
  const on = game.statsConsent() === "yes";
  return (
    <button class="btn big" data-tip={Stats.TOGGLE_TIP} onClick={() => game.setStatsConsent!(!on)}>
      {on ? Stats.TOGGLE_ON : Stats.TOGGLE_OFF}
    </button>
  );
}

/** The decision before the first game: send play statistics or not. Both
 * answers are one click and equally big; either one opens the start screen. */
function StatsSheet({ game }: { game: GameApi }) {
  return (
    <Sheet title={Stats.ASK_TITLE} body={Stats.ASK_TEXT} width={520}>
      <div class="stats-choice">
        <button class="btn big share-btn" onClick={() => game.setStatsConsent!(true)}>{Stats.ASK_YES}</button>
        <button class="btn big" onClick={() => game.setStatsConsent!(false)}>{Stats.ASK_NO}</button>
      </div>
      <button class="btn link" onClick={() => game.showOverlay({ kind: "privacy", back: "start" })}>{Stats.ASK_MORE}</button>
    </Sheet>
  );
}

function SoundButton({ game }: { game: GameApi }) {
  return (
    <button class="btn big" onClick={() => game.setSound(!game.settings.sound)}>
      {game.settings.sound ? L("Ton: an", "Sound: on") : L("Ton: aus", "Sound: off")}
    </button>
  );
}

// --- Start: mode choice ---------------------------------------------------------------

function LockIcon() {
  return (
    <svg class="lock-icon" width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={L("gesperrt", "locked")}>
      <path d="M4 6V4a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.6" />
      <rect x="2.5" y="6" width="9" height="6.5" rx="1.2" fill="currentColor" />
    </svg>
  );
}

function StartSheet({ game, o, phone }: { game: GameApi; o: Extract<Overlay, { kind: "start" }>; phone: boolean }) {
  const w = 736; // the middle column; four countries a row, so a laptop needs no scrolling
  const inGame = game.sim !== null && (game.sim.state === "running" || game.sim.state === "upgrade");
  const picked = game.settings.country;
  const camp = game.campaign?.() ?? null;
  // Sven, 2026-12-17: "the start screen is overloaded; everything from the
  // campaign on in its own tab". Countries first, the campaign one click away.
  const [tab, setTab] = useState<"play" | "campaign">("play");
  const tabs = camp !== null && <SheetTabs tabs={[["play", L("Spielen", "Play")], ["campaign", L(`Kampagne ★ ${camp.total}`, `Campaign ★ ${camp.total}`)]]} on={tab} pick={setTab} />;
  if (tab === "campaign" && camp !== null) {
    return (
      <Sheet title="Energiewende" width={680}>
        {tabs}
        <CampaignBlock camp={camp} onFinale={campaignComplete(camp) ? () => game.showFinale?.() : undefined} />
        <div class="ov-row">
          {camp.next !== null && (
            <button class="btn big" onClick={() => game.startGame(Config.Mode.TOKENS, undefined, camp.next!)}>
              {L(`${countryName(camp.next)} spielen`, `Play ${countryName(camp.next)}`)}
            </button>
          )}
          <button class="btn big" onClick={() => setTab("play")}>
            {L("Alle Länder", "All countries")}
          </button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet
      title="Energiewende"
      width={w}
      body={L(
        "Versorge ein Land eine Woche lang mit Strom: ohne Blackout und unter dem CO₂-Budget.",
        "Keep a country powered for one week: no blackout, and within the CO₂ budget.",
      )}>
      {tabs}
      {o.canContinue && <Pick title={L("Weiterspielen", "Continue")} text={o.saveText} onClick={() => game.continueGame()} minHeight={62} />}
      <DailyBlock game={game} />
      <div class="country-grid">
        {countriesInOrder().map(({ country: c, no }) => {
          const best = game.highscores?.(c.id)[0];
          const stars = camp?.countries.find((x) => x.country === c.id)?.stars ?? 0;
          const next = camp?.next === c.id;
          if (camp !== null && countryLocked(camp, c.id)) {
            const t = lockTexts(camp);
            return (
              <div key={c.id} class="country-card locked" role="group" aria-label={L(`${c.name}, gesperrt`, `${c.name}, locked`)}>
                {no !== null && <span class="country-no">{no}</span>}
                <span class="country-top">
                  <strong>{c.name}</strong>
                  <LockIcon />
                  <CountryArt country={c.id} locked />
                </span>
                <span class="country-rule">{c.ruleTitle}</span>
                <span class="country-blurb">{t.rule}</span>
                <span class="country-missing">{t.missing}</span>
                <span class="country-blurb">{t.how}</span>
              </div>
            );
          }
          const cls = ["country-card", c.id === picked ? "last" : "", next ? "camp-next" : ""].filter((x) => x !== "").join(" ");
          return (
            <button key={c.id} class={cls} onClick={() => game.startGame(Config.Mode.TOKENS, undefined, c.id)}>
              {no !== null && <span class="country-no">{no}</span>}
              <span class="country-top">
                <strong>{c.name}</strong>
                <CountryArt country={c.id} />
                {camp !== null && (
                  <span class="camp-stars" aria-label={L(`${stars} von 3 Sternen`, `${stars} of 3 stars`)}>
                    {starText(stars)}
                  </span>
                )}
                {/* Nothing before a first record: a "neu" here was mistaken for "Was ist neu". */}
                {best !== undefined && <span class="country-best">{L("Bestwert", "Best")} {best.score}</span>}
              </span>
              {next && <span class="camp-badge">{L("Kampagne: als Nächstes", "Campaign: up next")}</span>}
              <span class="country-rule">{c.ruleTitle}</span>
              <span class="country-blurb">{c.blurb}</span>
              {/* The way to the finale: what each country without a star still needs. */}
              {camp !== null && stars === 0 && c.id !== FINALE_COUNTRY && <span class="country-goal">{L(`1. Stern: gewinnen mit ${thresholdsFor(c.id)[0]} Punkten`, `1st star: win with ${thresholdsFor(c.id)[0]} points`)}</span>}
            </button>
          );
        })}
      </div>
      <p class="ov-small">
        {phone
          ? L(
              "Ziehen von Punkt zu Punkt baut eine Trasse. Lange drücken reißt ab. Lange drücken auf ein Kohlekraftwerk schaltet es ab.",
              "Drag from point to point to build a line. Long-press to demolish. Long-press a coal plant to shut it down.",
            )
          : L(
              "Ziehen von Punkt zu Punkt baut eine Trasse. Rechtsklick reißt ab. Rechtsklick auf ein Kohlekraftwerk schaltet es ab.",
              "Drag from point to point to build a line. Right-click to demolish. Right-click a coal plant to shut it down.",
            )}
      </p>
      <div class="ov-row start-links">
        {inGame && <BackButton onClick={() => game.escape()} />}
        <button class="btn big" onClick={() => game.showOverlay({ kind: "highscores", back: "start" })}>
          {L("Bestenliste", "Leaderboard")}
        </button>
        <button class="btn big" onClick={() => game.showOverlay({ kind: "news", back: "start", entries: NEWS.slice(0, 1) })}>
          {L("Was ist neu?", "What’s new")}
        </button>
        <button class="btn big" onClick={() => game.showOverlay({ kind: "credits", back: "start" })}>
          Credits
        </button>
        <button class="btn big" onClick={() => game.showOverlay({ kind: "privacy", back: "start" })}>
          {Stats.PRIVACY_TITLE}
        </button>
        <button class="btn big" onClick={() => game.showOverlay({ kind: "feedback", back: "start" })}>
          Feedback
        </button>
        <SoundButton game={game} />
        <LangButton game={game} />
        <StatsButton game={game} />
      </div>
      {!game.ownsSave && <p class="ov-small danger">{L("Das Spiel ist in einem anderen Tab offen: dieser Tab speichert nicht.", "The game is open in another tab: this tab doesn't save.")}</p>}
    </Sheet>
  );
}

/** Roadmap r7: the Herausforderung des Tages, one block above the country
 * cards: today's country and date, the own best of today. */
function DailyBlock({ game }: { game: GameApi }) {
  // The UI's local calendar day; the game and the sim never read the clock.
  const date = localDateKey(new Date());
  const ch = dailyChallenge(date);
  if (ch === null || game.startDaily === undefined) return null;
  const best = game.dailyBest?.(date)[0];
  return (
    <button class="daily-block" onClick={() => game.startDaily?.(date)}>
      <span class="daily-top">
        <strong>{L("Herausforderung des Tages", "Daily challenge")}</strong>
        <span class="daily-date">{dateText(date)}</span>
      </span>
      <span class="daily-country">{countryName(ch.country)}</span>
      <span class="daily-best">
        {best !== undefined ? L(`Dein Bestwert heute: ${best.score}`, `Your best today: ${best.score}`) : L("Heute noch nicht gespielt", "Not played yet today")}
      </span>
      <span class="daily-explain">
        {L("Heute für alle gleich: dasselbe Land, dieselbe Karte, dasselbe Wetter. Morgen gibt es eine neue.", "The same for everyone today: same country, map and weather. A new one tomorrow.")}
      </span>
    </button>
  );
}

/** Kampagne mit Sternen (roadmap r8): the path over the countries, the stars
 * so far and the start bonus they bring. A recommendation; only the finale is locked. */
function CampaignBlock({ camp, onFinale }: { camp: CampaignState; onFinale?: () => void }) {
  const bonus = startBonusText(camp.bonus);
  return (
    <div class="camp-block">
      <div class="camp-path">
        <strong>{L("Kampagne", "Campaign")}</strong>
        {camp.countries.map((c, i) => (
          <span key={c.country} class={c.country === camp.next ? "camp-step next" : c.open ? "camp-step" : "camp-step later"}>
            {i > 0 && <span class="camp-arrow">→</span>}
            {countryCode(c.country)} {countryLocked(camp, c.country) ? <LockIcon /> : starText(c.stars)}
          </span>
        ))}
      </div>
      <ul class="camp-goals">
        {camp.countries.map((c) => (
          <li key={c.country}>
            <b>{countryName(c.country)}</b> {thresholdText(c.country)}
          </li>
        ))}
      </ul>
      {/* Play-test 4: "I did not understand the campaign". Three steps in a box. */}
      <div class="camp-explain">
        <strong>{L("So geht die Kampagne", "How the campaign works")}</strong>
        <ol>
          <li>
            {L("Spiel die Länder in der Reihenfolge oben. Fett ist das nächste.", "Play the countries in the order above. The bold one is next.")}
          </li>
          <li>
            {L("Dein Bestwert aus einem gewonnenen Spiel bringt bis zu 3 Sterne", "Your best score from a won game earns up to 3 stars")}
            {camp.next !== null ? ` (${countryCode(camp.next)}: ${thresholdText(camp.next)})` : ""}
            {L(". Ab 1 Stern ist das nächste Land dran.", ". At 1 star the next country is up.")}
          </li>
          <li>
            {startBonusRule()}{" "}
            {camp.total > 0 && bonus !== ""
              ? L(`Du hast ${camp.total} Sterne: ${bonus} zum Start.`, `You have ${camp.total} stars: ${bonus} to start.`)
              : L("Noch keine Sterne: der erste kommt mit deinem ersten guten Spiel.", "No stars yet: the first comes with your first good game.")}
          </li>
        </ol>
        {countryLocked(camp, FINALE_COUNTRY) && (
          <p class="camp-lock">
            <LockIcon /> <b>{L(`Finale ${countryName(FINALE_COUNTRY)}`, `The finale, ${countryName(FINALE_COUNTRY)}`)}</b>: {lockTexts(camp).rule} {lockTexts(camp).missing}
          </p>
        )}
        <span class="ov-small">{L("Die Reihenfolge ist nur ein Vorschlag. Gesperrt ist nur das Finale.", "The order is just a suggestion. Only the finale is locked.")}</span>
        {onFinale !== undefined && (
          <button class="btn camp-finale" onClick={onFinale}>
            {L("Alle Länder geschafft: Ehrung nochmal ansehen", "Every country done: watch the ceremony again")}
          </button>
        )}
      </div>
    </div>
  );
}

// --- In-game menu ---------------------------------------------------------------------

/** Title of the save card after a click (menu.gd _save_pressed). */
export function saveTitle(r: ReturnType<GameApi["saveNow"]> | null): string {
  if (r === null) return L("Speichern", "Save");
  if (r === "failed") return L("Speichern fehlgeschlagen", "Saving failed");
  if (r === "not_owner") return L("Nicht gespeichert: anderer Tab", "Not saved: other tab");
  return L("Gespeichert", "Saved");
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

/** `phone`: the phone layouts have no top buttons, so feedback and full
 * screen are in the menu there. */
function MenuSheet({ game, phone, fullscreen }: { game: GameApi; phone: boolean; fullscreen: boolean }) {
  const [saved, setSaved] = useState<ReturnType<GameApi["saveNow"]> | null>(null);
  const sim = game.sim;
  return (
    <Sheet title="Energiewende" body={sim !== null ? L("Das Spiel ist pausiert.", "The game is paused.") : L("Versorge ein Land eine Woche lang mit Strom.", "Keep a country powered for one week.")} width={440}>
      {sim !== null && <Pick title={L("Weiterspielen", "Continue")} text={L("Zurück zum Spiel", "Back to the game")} onClick={() => game.resume()} minHeight={62} />}
      {sim !== null && <ShareButton game={game} look="pick" />}
      {sim !== null && <Pick title={saveTitle(saved)} text={L("Sichert den Spielstand (auch automatisch alle 2 s)", "Saves your game (also automatically every 2 s)")} onClick={() => setSaved(game.saveNow())} minHeight={62} />}
      {sim !== null && (
        <Pick title={L("Erfolge", "Achievements")} text={L(`${sim.achieved.length} von ${achievementsInPlay(sim).length} erreicht${game.unseenAchievements() > 0 ? ` · ${game.unseenAchievements()} neu` : ""}`, `${sim.achieved.length} of ${achievementsInPlay(sim).length} reached${game.unseenAchievements() > 0 ? ` · ${game.unseenAchievements()} new` : ""}`)} onClick={() => game.showOverlay({ kind: "achievements", back: "menu" })} minHeight={62} />
      )}
      <Pick title={L("Bestenliste", "Leaderboard")} text={L("Deine besten Spiele mit Punkten", "Your best games with points")} onClick={() => game.showOverlay({ kind: "highscores", back: "menu" })} minHeight={62} />
      <Pick title={L("Neues Spiel", "New game")} text={L("Land wählen und neu anfangen", "Pick a country and start over")} onClick={() => game.showOverlay({ kind: "start", canContinue: false, saveText: "" })} minHeight={62} />
      {/* Desktop has the selector at the top right; phones only have the menu. */}
      <span class="menu-style"><Pick title={L("Spielstil", "Visual style")} text={L("Aussehen von Karte und Oberfläche ändern", "Change the map and interface appearance")} onClick={() => game.showOverlay({ kind: "styles", back: "menu" })} minHeight={62} /></span>
      <Pick title={L("Was ist neu", "What's new")} text={L(`Das letzte Update: ${NEWS[0].date}`, `Latest update: ${NEWS[0].date}`)} onClick={() => game.showOverlay({ kind: "news", back: "menu", entries: NEWS.slice(0, 1) })} minHeight={62} />
      <Pick title="Credits" text={L("Schriften, Klänge, Bibliotheken", "Fonts, sounds, libraries")} onClick={() => game.showOverlay({ kind: "credits", back: "menu" })} minHeight={62} />
      <Pick title={Stats.PRIVACY_TITLE} text={L("Was das Spiel speichert und schickt", "What the game stores and sends")} onClick={() => game.showOverlay({ kind: "privacy", back: "menu" })} minHeight={62} />
      {phone && <Pick title="Feedback" text={L("Fehler, Ideen, Balancing an das Team schicken", "Send bugs, ideas, balancing to the team")} onClick={() => game.showOverlay({ kind: "feedback", back: "menu" })} minHeight={62} />}
      {phone && fullscreen ? (
        <div class="ov-row">
          <SoundButton game={game} />
          <LangButton game={game} />
          <button class="btn big" onClick={toggleFullscreen}>
            {L("Vollbild", "Fullscreen")}
          </button>
        </div>
      ) : (
        <div class="ov-row">
          <SoundButton game={game} />
          <LangButton game={game} />
        </div>
      )}
      <div class="ov-row">
        <StatsButton game={game} />
      </div>
      {!game.ownsSave && <p class="ov-small danger">{L("Das Spiel ist in einem anderen Tab offen: dieser Tab speichert nicht.", "The game is open in another tab: this tab doesn't save.")}</p>}
      {storageBlocked(game) && <p class="ov-small danger">{L("Hinweis: Der Browser erlaubt hier kein dauerhaftes Speichern (privates Fenster?).", "Note: this browser won't save anything permanently here (private window?).")}</p>}
    </Sheet>
  );
}

/** Game.storageBlocked (not part of GameApi): the browser keeps nothing. */
function storageBlocked(game: GameApi): boolean {
  return (game as Partial<{ storageBlocked: boolean }>).storageBlocked === true;
}

// --- Evening: supply and upgrade --------------------------------------------------------

/** `uses` value for a finished goal that waits for another evening. */
const LATER = -1;

/** What tomorrow asks for, so it can be planned tonight (Henrik, 2026-12-18):
 * the new areas with their hour, and the highest demand against today's. */
function TomorrowCard({ sim }: { sim: Sim }) {
  const ahead = sim.areasAhead();
  if (sim.classicRules) return null;
  const peak = Math.max(...demandForecast(sim).map((d) => d.homes + d.industry));
  const today = Math.max(...(sim.lastDayLog?.demand ?? [0]));
  const more = Math.round(peak) - Math.round(today);
  return (
    <div class="tomorrow">
      <b>{ahead.length === 0 ? L("Morgen kommt kein neues Gebiet.", "No new area tomorrow.") : `${L("Morgen neu: ", "New tomorrow: ")}${ahead.map((a) => sim.areaText(a)).join(", ")}.`}</b>{" "}
      {L(`Höchster Bedarf morgen ${Math.round(peak)} GW`, `Highest demand tomorrow ${Math.round(peak)} GW`)}
      {today > 0 && L(`, heute ${Math.round(today)} GW (${more >= 0 ? "+" : "−"}${Math.abs(more)}).`, `, today ${Math.round(today)} GW (${more >= 0 ? "+" : "−"}${Math.abs(more)}).`)}
    </div>
  );
}

function UpgradeSheet({ game, finishedDay, phone }: { game: GameApi; finishedDay: number; phone: boolean }) {
  const sim = game.sim;
  // Kept while the card is folded away: the picks survive a look at the map.
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<[number, number]>([-1, -1]); // [supply, upgrade]
  const [goal, setGoal] = useState("");
  const [uses, setUses] = useState<Readonly<Record<string, number>>>({}); // LATER = keep it for another evening
  if (sim === null) return null;
  if (game.peeking) {
    return (
      <div class="peek-bar" role="region" aria-label={L("Abendkarte eingeklappt", "Evening card folded away")}>
        <span>{L(`Tag ${finishedDay} geschafft · Karte ansehen, dann wählen`, `Day ${finishedDay} done · view the map, then pick`)}</span>
        <button class="btn big on" onClick={() => game.peek(false)}>
          {L("Upgrades zeigen", "Show upgrades")}
        </button>
      </div>
    );
  }
  const w = 720;
  const heads = upgradeHeads(finishedDay, sim.ecoTier);
  const goals = sim.researchGoals();
  const ready = Config.RESEARCH.filter((r) => sim.researchReady.includes(r.id));

  const review = (
    <div key="review" class="eve-part">
      <p class="ov-body" style={{ color: ecoSummaryColor(finishedDay, sim.ecoTier) }}>
        {ecoSummary(finishedDay, sim.ecoShare, sim.ecoTier, sim.ecoCo2)}
      </p>
      {eveningRewardText(sim) !== "" && <p class="ov-body">{eveningRewardText(sim)}</p>}
      {sim.lastDayLog !== null && <DayReviewCard log={sim.lastDayLog} width={w - 80} />}
      <TomorrowCard sim={sim} />
    </div>
  );
  const cards = (section: 0 | 1) => {
    const items = section === 0 ? sim.supplyChoices : sim.upgradeChoices;
    return (
      <div key={heads[section]} class="eve-part">
        <div class="section-head">{heads[section]}</div>
        <div class={section === 0 ? "ov-row picks supply" : "ov-row picks"}>
          {items.map((it, i) => (
            <Pick key={it.id} title={cardTitle(it.id, it.title)} text={cardText(it.id, it.text)} catchText={"catchText" in it ? it.catchText : undefined} icon={CARD_ICONS[it.id]} cardId={it.id} on={picked[section] === i} minHeight={96}
              textWidth={cardTextWidth(w, items.length)}
              onClick={() => setPicked(section === 0 ? [i, picked[1]] : [picked[0], i])} />
          ))}
        </div>
      </div>
    );
  };
  // Forschung (Ben and Henrik, 2026-12-18): an open list, no luck.
  const researched = ready.map((r) => (
    <div key={r.id} class="eve-part">
      <div class="section-head">{L(`FERTIG ERFORSCHT: ${r.title} · was machst du daraus?`, `RESEARCH DONE: ${r.title} · what do you make of it?`)}</div>
      <div class="ov-row picks">
        {r.uses.map((u, i) => (
          <Pick key={i} title={cardTitle(u.id, u.title)} text={cardText(u.id, u.text)} icon={game.settings.style === "original" ? undefined : CARD_ICONS[u.id]} cardId={u.id} on={uses[r.id] === i} minHeight={64} textWidth={cardTextWidth(w, 3)} onClick={() => setUses({ ...uses, [r.id]: i })} />
        ))}
        <Pick title={L("Später", "Later")} text={L("Aufheben und an einem anderen Abend entscheiden.", "Keep it and decide on another evening.")} on={uses[r.id] === LATER} minHeight={64} textWidth={cardTextWidth(w, 3)} onClick={() => setUses({ ...uses, [r.id]: LATER })} />
      </div>
    </div>
  ));
  const goalList = goals.length > 0 && (
    <div key="goals" class="eve-part">
      <div class="section-head">{L("NEUE FORSCHUNG · wähle 1 Ziel, morgen Abend entscheidest du, was daraus wird", "NEW RESEARCH · pick 1 goal, tomorrow evening you decide what comes of it")}</div>
      <div class="ov-row picks goals">
        {goals.map((r) => (
          <Pick key={r.id} title={cardTitle(r.id, r.title)} text={r.text} icon={game.settings.style === "original" ? undefined : CARD_ICONS[r.id]} cardId={r.id} on={goal === r.id} minHeight={64} textWidth={cardTextWidth(w, 3)} onClick={() => setGoal(r.id)} />
        ))}
      </div>
    </div>
  );

  // In steps, so that each one fits the window without scrolling (a player,
  // 2026-12-18: "the day end card is now way too big"). Two on a computer:
  // today with what the research brought, then the picks for tomorrow. So the
  // result never stands above the new goal, which read as "the result above
  // its choice" (Henrik). A phone gets one thing per step. `ok`: what this
  // step asks for is picked.
  const usesOk = ready.every((r) => r.id in uses);
  const goalOk = goals.length === 0 || goal !== "";
  const steps: { parts: ComponentChildren; ok: boolean }[] = phone
    ? [{ parts: review, ok: true }, ...(ready.length > 0 ? [{ parts: researched, ok: usesOk }] : []), { parts: cards(0), ok: picked[0] !== -1 }, { parts: cards(1), ok: picked[1] !== -1 }, ...(goals.length > 0 ? [{ parts: goalList, ok: goalOk }] : [])]
    : [{ parts: [review, researched], ok: usesOk }, { parts: [cards(0), cards(1), goalList], ok: picked[0] !== -1 && picked[1] !== -1 && goalOk }];
  const at = Math.min(step, steps.length - 1);
  const next = (): void => {
    if (at < steps.length - 1) setStep(at + 1);
    else game.chooseUpgrade(picked[1], picked[0], goal, Object.fromEntries(Object.entries(uses).filter(([, i]) => i !== LATER)));
  };
  return (
    // The key: each step starts at its top.
    <Sheet key={at} title={L(`Tag ${finishedDay} geschafft`, `Day ${finishedDay} done`)} body={L(`Schritt ${at + 1} von ${steps.length}`, `Step ${at + 1} of ${steps.length}`)} width={w}>
      {/* The picks are made with the numbers in view (Henrik, 2026-12-19). */}
      {at > 0 && <KeyStats sim={sim} look="evening" />}
      {steps[at].parts}
      <div class="ov-row">
        {/* In every step: the picks are made looking at the map (Henrik, 2026-12-18). */}
        <button class="btn big" onClick={() => game.peek(true)} data-tip={L("Die Karte zeigen, ohne zu wählen. Danach holt „Upgrades zeigen“ (oder Esc) diese Karte zurück.", "Look at the map without picking. Then “Show upgrades” (or Esc) brings this card back.")}>
          {phone && at > 0 ? L("Karte", "Map") : L("Karte ansehen", "View map")}
        </button>
        {at > 0 && (
          <button class="btn big" onClick={() => setStep(at - 1)}>
            {L("Zurück", "Back")}
          </button>
        )}
        <button class="btn big" disabled={!steps[at].ok} onClick={next}>
          {at < steps.length - 1 ? L("Weiter", "Next") : L("Nächster Tag", "Next day")}
        </button>
      </div>
    </Sheet>
  );
}

// --- Confirm, end -------------------------------------------------------------------------

function ConfirmSheet({ game, o }: { game: GameApi; o: Extract<Overlay, { kind: "confirm" }> }) {
  return (
    <Sheet title={o.title} body={o.body} width={460}>
      <div class="ov-row">
        <button class="btn big" onClick={() => game.confirm(false)}>
          {L("Abbrechen", "Cancel")}
        </button>
        <button class="btn big" onClick={() => game.confirm(true)}>
          {L("Ja, abschalten", "Yes, shut down")}
        </button>
      </div>
    </Sheet>
  );
}

/** "12.12.", the day reached: one row of the highscore table. */
function HighscoreTable({ list, mark }: { list: readonly Pick<HighscoreEntry, "id" | "score" | "won" | "day" | "at">[]; mark?: string }) {
  if (list.length === 0) return <p class="ov-small">{L("Noch keine Einträge. Spiel eine Woche, dann steht hier dein Ergebnis.", "No entries yet. Play a week and your result shows up here.")}</p>;
  return (
    <ol class="hs-list">
      {list.map((e, i) => (
        <li key={e.id} class={e.id === mark ? "hs-row mine" : "hs-row"}>
          <span class="hs-rank">{i + 1}.</span>
          <span class="hs-score">{e.score}</span>
          <span class="hs-meta">
            {e.won ? L("Woche geschafft", "Week done") : L(`bis Tag ${e.day}`, `to day ${e.day}`)} ·{" "}
            {new Date(e.at).toLocaleDateString(lang() === "en" ? "en-GB" : "de-DE", { day: "2-digit", month: "2-digit" })}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The rating at the end: big number, label, the four parts. */
function ScoreBox({ o }: { o: Extract<Overlay, { kind: "end" }> }) {
  const s = o.score;
  const r = o.record;
  const d = o.daily;
  const place = !r.saved
    ? L("Nicht gespeichert: der Browser erlaubt hier kein Speichern.", "Not saved: this browser won't save here.")
    : d !== undefined
      ? d.rank === 1
        ? L(`Dein Bestwert in der Herausforderung vom ${dateText(d.date)}!`, `Your best in the challenge of ${dateText(d.date)}!`)
        : d.rank > 0
          ? L(`Platz ${d.rank} in der Herausforderung vom ${dateText(d.date)}`, `#${d.rank} in the challenge of ${dateText(d.date)}`)
          : L(`Nicht unter deinen besten ${DAILY_PER_DATE} dieser Herausforderung`, `Not in your top ${DAILY_PER_DATE} for this challenge`)
    : r.rank === 1
      ? L("Neuer Rekord!", "New record!")
      : r.rank > 0
        ? L(`Platz ${r.rank} in deiner Bestenliste`, `#${r.rank} on your leaderboard`)
        : L("Nicht unter deinen besten 10", "Not in your top 10");
  return (
    <div class="score-box">
      <div class="score-top">
        <span class="score-total">{s.total}</span>
        <span class="score-of">{L("von 100", "of 100")}</span>
        <span class="score-label">{s.label}</span>
      </div>
      <div class="score-parts">
        {s.parts.map((p) => (
          <div class="score-part" key={p.title} data-tip={p.hint}>
            <span>
              {p.title}
              <small class="score-hint">{p.hint}</small>
            </span>
            <div class="ach-bar">
              <div style={{ width: `${Math.round((100 * p.points) / p.max)}%` }} />
            </div>
            <span class="score-pts">
              {p.points}/{p.max}
            </span>
          </div>
        ))}
      </div>
      {s.lasted < 1 && (
        <p class="ov-small">
          {L(`Spiel vor Ende der Woche vorbei: alle Teile zählen nur zu ${Math.round(s.lasted * 100)} %.`, `Game over before the week was done: every part counts only ${Math.round(s.lasted * 100)} %.`)}
        </p>
      )}
      <p class={(d !== undefined ? d.rank : r.rank) === 1 ? "score-place best" : "score-place"}>{place}</p>
    </div>
  );
}

/** Two or more views of one sheet. */
export function SheetTabs<T extends string>({ tabs, on, pick }: { tabs: readonly (readonly [T, string])[]; on: T; pick: (t: T) => void }) {
  return (
    <div class="hs-tabs sheet-tabs" role="tablist">
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={on === id} class={on === id ? "btn hs-tab on" : "btn hs-tab"} onClick={() => pick(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Sven, 2026-12-17: "at the end a statistics tab, with more than the usual
 * one". Every day as one bar (what supplied it, what was missing), then the
 * week in numbers. */
function WeekStats({ sim }: { sim: Sim }) {
  const days = weekDays(sim);
  const shown = LAYERS.filter((l) => days.some((d) => d[l.key] > 0.5));
  const max = Math.max(1, ...days.map((d) => shown.reduce((a, l) => a + d[l.key], 0) + d.unserved));
  const rows = weekRows(sim).filter((r) => r.action === undefined);
  const days100 = days.filter((d) => d.unserved < 0.5).length;
  const worst = days.reduce<(typeof days)[number] | null>((a, d) => (d.unserved > (a?.unserved ?? 0.5) ? d : a), null);
  return (
    <div class="week-stats">
      <div class="week-bars" role="img" aria-label={L("Strom je Tag nach Herkunft", "Power per day by source")}>
        {days.map((d) => {
          const green = d.green + d.storage + d.import + d.h2;
          const all = green + d.nuclear + d.gas + d.coal;
          return (
            <div class="week-day" key={d.day}>
              <span class="week-bar">
                {d.unserved > 0.5 && <i style={{ height: `${(100 * d.unserved) / max}%`, background: Config.C_DANGER }} />}
                {[...shown].reverse().map((l) => (d[l.key] > 0 ? <i key={l.key} style={{ height: `${(100 * d[l.key]) / max}%`, background: l.color }} /> : null))}
              </span>
              <b>{L(`Tag ${d.day}`, `Day ${d.day}`)}</b>
              <small>{all > 0 ? L(`${Math.round((100 * green) / all)} % Öko`, `${Math.round((100 * green) / all)} % green`) : ""}</small>
            </div>
          );
        })}
      </div>
      <div class="day-review-legend">
        {shown.map((l) => (
          <span key={l.key}>
            <i style={{ background: l.color }} />
            {L(l.de, l.en)}
          </span>
        ))}
        {days.some((d) => d.unserved > 0.5) && (
          <span>
            <i style={{ background: Config.C_DANGER }} />
            {L("fehlte", "missing")}
          </span>
        )}
      </div>
      <dl class="week-rows">
        <dt>{L("Tage ohne Lücke", "Days without a gap")}</dt>
        <dd>{L(`${days100} von ${days.length}`, `${days100} of ${days.length}`)}</dd>
        {worst !== null && <dt>{L("Schwerster Tag", "Hardest day")}</dt>}
        {worst !== null && <dd>{L(`Tag ${worst.day}: ${Math.round(worst.unserved)} GWh fehlten`, `Day ${worst.day}: ${Math.round(worst.unserved)} GWh missing`)}</dd>}
        {rows.map((r) => [<dt key={r.title}>{r.title}</dt>, <dd key={`${r.title}v`}>{r.value !== "" ? r.value : r.sub}</dd>])}
      </dl>
    </div>
  );
}

function EndSheet({ game, o }: { game: GameApi; o: Extract<Overlay, { kind: "end" }> }) {
  const [tab, setTab] = useState<"result" | "stats">("result");
  const tabs = <SheetTabs tabs={[["result", L("Ergebnis", "Result")], ["stats", L("Statistik", "Stats")]]} on={tab} pick={setTab} />;
  if (tab === "stats" && game.sim !== null) {
    return (
      <Sheet title={L("Deine Woche", "Your week")} width={520}>
        {tabs}
        <WeekStats sim={game.sim} />
      </Sheet>
    );
  }
  return (
    <Sheet title={`${o.won ? L("Woche geschafft!", "Week done!") : L("Spiel vorbei", "Game over")} · ${countryById(game.sim?.country ?? "de")?.name ?? ""}`} body={`${o.reason}\n\n${o.stats}`} width={520}>
      {game.sim !== null && tabs}
      <ScoreBox o={o} />
      <ShareButton game={game} end={{ score: o.score.total, label: o.score.label, won: o.won }} />
      {/* Top three only: with five rows the sheet was taller than a 720 px laptop screen. */}
      {o.record.list.length > 1 && <HighscoreTable list={o.record.list.slice(0, 3)} mark={o.record.rank > 0 ? o.record.list[o.record.rank - 1].id : undefined} />}
      {o.daily !== undefined && o.daily.list.length > 1 && <HighscoreTable list={o.daily.list.slice(0, 3)} mark={o.daily.rank > 0 ? o.daily.list[o.daily.rank - 1].id : undefined} />}
      {o.daily !== undefined && <DailyShare text={o.daily.share} />}
      <div class="ov-row picks">
        {o.daily !== undefined ? (
          <Pick title={L("Nochmal", "Play again")} text={L(`Herausforderung ${dateText(o.daily.date)}`, `Challenge ${dateText(o.daily.date)}`)} onClick={() => game.startDaily?.(o.daily!.date)} minHeight={64} />
        ) : (
          <Pick title={L("Nochmal", "Play again")} text={countryById(game.sim?.country ?? "de")?.name ?? ""} onClick={() => game.startGame(Config.Mode.TOKENS, undefined, game.sim?.country)} minHeight={64} />
        )}
        <Pick title={L("Anderes Land", "Other country")} text={L("Zur Länderauswahl", "To the country list")} onClick={() => game.showOverlay({ kind: "start", canContinue: false, saveText: "" })} minHeight={64} />
      </div>
      <Pick title={L("Wie war's?", "How was it?")} text={L("Feedback an das Team schicken", "Send feedback to the team")} onClick={() => game.showOverlay({ kind: "feedback", back: "end" })} minHeight={56} />
    </Sheet>
  );
}

/** Roadmap r7: the result as text to share. Copies through the clipboard; if
 * the browser refuses, the text is marked so Strg+C copies it. */
function DailyShare({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state === "manual") box.current?.select();
  }, [state]);
  const copy = async () => {
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    setState((await copyText(text, clip)) ? "copied" : "manual");
  };
  return (
    <div class="daily-share">
      <textarea ref={box} class="daily-share-text" readOnly rows={3} value={text} onFocus={(e) => e.currentTarget.select()} />
      <div class="daily-share-row">
        <button class="btn" onClick={() => void copy()}>
          {L("Ergebnis kopieren", "Copy result")}
        </button>
        {state === "copied" && <span class="daily-copied">{L("Kopiert! Jetzt einfügen und teilen.", "Copied! Now paste and share.")}</span>}
        {state === "manual" && <span class="daily-manual">{L("Kopieren ging nicht: der Text ist markiert, kopiere ihn mit Strg+C.", "Copying failed: the text is selected, copy it with Ctrl+C.")}</span>}
      </div>
    </div>
  );
}

// --- Achievements, credits ---------------------------------------------------------------

function HighscoresSheet({ game }: { game: GameApi }) {
  const [country, setCountry] = useState(game.sim?.country ?? game.settings.country);
  const list = game.highscores?.(country) ?? [];
  return (
    <Sheet title={L("Bestenliste", "Leaderboard")} body={L("Deine besten 10 Spiele pro Land in diesem Browser, 0 bis 100 Punkte.", "Your 10 best games per country in this browser, 0 to 100 points.")} width={520}>
      <div class="hs-tabs" role="tablist">
        {countriesInOrder().map(({ country: c }) => (
          <button key={c.id} role="tab" aria-selected={c.id === country} class={c.id === country ? "btn hs-tab on" : "btn hs-tab"} onClick={() => setCountry(c.id)}>
            {c.name}
          </button>
        ))}
      </div>
      <HighscoreTable list={list} />
      <BackButton onClick={() => game.escape()} />
    </Sheet>
  );
}

function AchievementsSheet({ game }: { game: GameApi }) {
  const families = badgeFamilies(game.sim);
  const done = families.reduce((n, f) => n + f.steps.filter((st) => st.done).length, 0);
  const all = families.reduce((n, f) => n + f.steps.length, 0);
  return (
    <Sheet
      title={L("Erfolge", "Achievements")}
      body={
        game.sim !== null && !game.sim.classicRules
          ? L(
              `${done} von ${all} geschafft. Jede Reihe hat Bronze, Silber und Gold; jede Stufe zählt einmal pro Spiel. jede Belohnung kommt sofort. ${waitingRewardText(game.sim!)}`.trim(),
              `${done} of ${all} done. Every row has bronze, silver and gold; each tier counts once per game. each reward comes at once. ${waitingRewardText(game.sim!)}`.trim(),
            )
          : L(
              `${done} von ${all} geschafft. Jede Reihe hat Bronze, Silber und Gold; jede Stufe zählt einmal pro Spiel und bringt sofort eine Belohnung.`,
              `${done} of ${all} done. Every row has bronze, silver and gold; each tier counts once per game and gives a reward right away.`,
            )
      }
      width={560}>
      <div class="badge-grid">
        {families.map((f) => {
          const next = f.steps.find((st) => !st.done);
          return (
            <div key={f.id} class={f.reached > 0 ? "badge-card got" : "badge-card"}>
              <BadgeIcon icon={f.icon} tier={f.reached} size={44} />
              <div class="badge-main">
                <div class="ach-top">
                  <h4>{f.title}</h4>
                  <span class="badge-steps" aria-label={`${Config.TIER_NAMES[f.reached] ?? L("noch keine Stufe", "no tier yet")}`}>
                    {f.steps.map((st) => (
                      <span key={st.id} class={`badge-dot t${st.tier}${st.done ? " on" : ""}`} title={`${Config.TIER_NAMES[st.tier]}: ${st.text} (${st.reward})`} />
                    ))}
                  </span>
                </div>
                {next !== undefined ? (
                  <>
                    <div>
                      {Config.TIER_NAMES[next.tier]}: {next.text}
                    </div>
                    <div class="ach-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(next.progress * 100)}>
                      <div style={{ width: `${Math.round(next.progress * 100)}%` }} />
                    </div>
                    <div class="ach-reward">
                      {next.progressText !== "" ? `${next.progressText} · ` : ""}
                      {L("Belohnung:", "Reward:")} {next.reward}
                    </div>
                  </>
                ) : (
                  <div class="ach-reward">{L("Gold geschafft! Alle drei Stufen.", "Gold reached! All three tiers.")}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <BackButton onClick={() => game.escape()} />
    </Sheet>
  );
}

function NewsSheet({ game, entries }: { game: GameApi; entries: readonly NewsEntry[] }) {
  // A long release note scrolls inside the card: the title stays on top and
  // "Los geht's" stays reachable at the bottom (Henrik, 2026-12-16). A fade
  // and "mehr" at the bottom edge say there is more below.
  const headline = entries.find((e) => e.headline !== undefined)?.headline;
  return (
    <div class="ov" role="dialog" aria-modal="true" aria-label={L("Was ist neu", "What's new")}>
      <div class="ov-center">
        <div class="ov-card news-card" style={{ width: "560px" }}>
          <h1>
            {L("Was ist neu", "What's new")}
            {headline !== undefined && <span class="news-headline">{headline}</span>}
          </h1>
          <CardScroll own>
            {entries.map((e) => {
              let group: string | undefined;
              return (
                <div key={e.id} class="news-entry">
                  <div class="section-head news-date">{e.date.toUpperCase()}</div>
                  {e.picture === "balance" && <BalancePicture />}
                  {e.items.map((it) => {
                    const head = it.group !== undefined && it.group !== group ? it.group : null;
                    group = it.group;
                    return (
                      <Fragment key={it.title}>
                        {head !== null && <div class="news-group">{head}</div>}
                        <div class="news-item">
                          <strong>{it.title}</strong>
                          <span>{it.text}</span>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              );
            })}
          </CardScroll>
          <div class="ov-row">
            <button class="btn big on" onClick={() => game.escape()}>
              {L("Los geht's", "Let's go")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PrivacySheet({ game }: { game: GameApi }) {
  const number = game.statsPlayer?.() ?? "";
  return (
    <Sheet title={Stats.PRIVACY_TITLE} body={Stats.PRIVACY_INTRO} width={560}>
      {Stats.PRIVACY_SECTIONS.map((s) => (
        <div key={s.heading} class="credits-sec">
          <div class="section-head">{s.heading.toUpperCase()}</div>
          <div>{s.text}</div>
        </div>
      ))}
      <div class="credits-sec">
        <div class="section-head">{Stats.PRIVACY_NUMBER.toUpperCase()}</div>
        <div class={number === "" ? "" : "privacy-number"}>{number === "" ? Stats.PRIVACY_NO_NUMBER : number}</div>
      </div>
      <div class="ov-row">
        <StatsButton game={game} />
        <BackButton onClick={() => game.escape()} />
      </div>
    </Sheet>
  );
}

function CreditsSheet({ game }: { game: GameApi }) {
  return (
    <Sheet title="Credits" width={560}>
      {CREDITS.map((s) => (
        <div key={s.heading} class="credits-sec">
          <div class="section-head">{s.heading.toUpperCase()}</div>
          {s.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      ))}
      <BackButton onClick={() => game.escape()} />
    </Sheet>
  );
}

// --- Feedback ---------------------------------------------------------------------------

/** What was typed survives closing the window (feedback.gd _draft). */
const draft = { category: "", text: "" };

/** The line under the text field (feedback.gd _update, _show): [text, colour]. */
export function feedbackStatusLine(status: FeedbackStatus, asked: boolean, blocker: string, text: string): [string, string] {
  if (status.kind === "sending") return [FB.SENDING_TEXT, "var(--ink-soft)"];
  if (asked && status.kind === "sent") return [FB.SENT_TEXT, "var(--green)"];
  if (asked && status.kind === "error") return [status.message, "var(--danger)"];
  if (blocker !== "") return [blocker, "var(--ink-soft)"];
  return [FB.countText(text), "var(--ink-soft)"];
}

function FeedbackSheet({ game }: { game: GameApi }) {
  const [category, setCategory] = useState(draft.category);
  const [text, setText] = useState(draft.text);
  /** True from a click on "Senden" until the text changes: show the outcome. */
  const [asked, setAsked] = useState(false);
  const status = game.feedback;
  const field = useRef<HTMLTextAreaElement>(null);
  // Ready to type at once (feedback.gd grab_focus).
  useEffect(() => field.current?.focus(), []);
  // Stored on the server: only now forget the text.
  useEffect(() => {
    if (asked && status.kind === "sent") {
      draft.text = "";
      setText("");
    }
  }, [asked, status.kind]);
  const blocker = game.feedbackBlocker(category, text);
  const [line, color] = feedbackStatusLine(status, asked, blocker, text);
  const send = (): void => {
    if (status.kind === "sending" || blocker !== "") return;
    setAsked(true);
    void game.sendFeedback(category, text).catch(() => undefined);
  };
  return (
    <Sheet title={FB.TITLE} body={FB.INTRO} width={560}>
      <div class="section-head">{FB.HEADING}</div>
      <div class="ov-row" style={{ gap: "8px" }}>
        {FB.CATEGORIES.map((c) => (
          <button key={c.key} class={category === c.key ? "btn big on" : "btn big"} data-tip={c.hint}
            onClick={() => {
              setCategory(c.key);
              draft.category = c.key;
              setAsked(false);
            }}>
            {c.label}
          </button>
        ))}
      </div>
      <textarea ref={field} class="fb-text" placeholder={FB.PLACEHOLDER} value={text}
        onInput={(e) => {
          const v = (e.currentTarget as HTMLTextAreaElement).value;
          draft.text = v;
          setText(v);
          setAsked(false);
        }} />
      <p class="fb-status" style={{ color }}>
        {line}
      </p>
      <div class="ov-row">
        <BackButton onClick={() => game.escape()} />
        <button class="btn big" disabled={status.kind === "sending" || blocker !== ""} onClick={send}>
          {L("Senden", "Send")}
        </button>
      </div>
    </Sheet>
  );
}

export function Overlays({ game, phone = false, fullscreen = false }: { game: GameApi; phone?: boolean; fullscreen?: boolean }) {
  const o = game.overlay;
  switch (o.kind) {
    case "none":
      return null;
    case "start":
      // Henrik, 2026-12-17: every player decides before playing, once (after
      // "Was ist neu?", which leads here). Answered: never again.
      if (game.statsConsent?.() === "ask" && game.sim === null) return <StatsSheet game={game} />;
      return <StartSheet game={game} o={o} phone={phone} />;
    case "menu":
      return <MenuSheet game={game} phone={phone} fullscreen={fullscreen} />;
    case "upgrade":
      // Keyed by day: the picks start fresh every evening.
      return <UpgradeSheet key={o.finishedDay} game={game} finishedDay={o.finishedDay} phone={phone} />;
    case "confirm":
      return <ConfirmSheet game={game} o={o} />;
    case "end":
      return <EndSheet game={game} o={o} />;
    case "achievements":
      return <AchievementsSheet game={game} />;
    case "credits":
      return <CreditsSheet game={game} />;
    case "privacy":
      return <PrivacySheet game={game} />;
    case "styles":
      return <StylesSheet game={game} />;
    case "news":
      return <NewsSheet game={game} entries={o.entries} />;
    case "tour":
      return <TourSheet game={game} step={o.step} />;
    case "briefing":
      return <BriefingSheet game={game} o={o} />;
    case "highscores":
      return <HighscoresSheet game={game} />;
    case "feedback":
      return <FeedbackSheet game={game} />;
    case "finale":
      // Over the end card or start screen it came from (closeFinale brings it back).
      return <FinaleSheet game={game} />;
    case "shared":
      return <SharedBar game={game} />;
  }
}
