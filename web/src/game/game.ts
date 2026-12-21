// Port of scripts/main.gd (game flow, time, tools, map input, info card),
// the save and overlay logic of scripts/ui/menu.gd and the rules of
// scripts/ui/feedback.gd. Owns the sim; the HTML interface (src/ui) only
// reads this state and calls these methods. No DOM: runs in Node for tests.
//
// Saving: one localStorage.setItem is the atomic write (storage.ts). Two tabs
// share one save; a BroadcastChannel decides which tab writes it: the tab that
// started or continued a game last announces itself, an older tab stops
// autosaving and says so.
import * as Config from "../sim/config";
import { TOUR_STEPS, markTour, tourDue, tourOpen } from "./tour";
import { LULL_CARD_AT, briefingHidden, currentNotice, setBriefingHidden, type Notice } from "./briefing";
import { Kind as K } from "../sim/config";
import { lineMix } from "../sim/flow_solver";
import { formatFixed, roundi } from "../sim/gdmath";
import type { PowerLine } from "../sim/power_line";
import type { PowerNode } from "../sim/power_node";
import { toJson } from "../sim/save";
import { Sim } from "../sim/sim";
import type { Vec2 } from "../sim/vec2";
import { PLACE_KINDS, simHoursForFrame } from "../map/demo";
import type { MapView } from "../map/map_view";
import type { DailyEnd, FeedbackStatus, GameApi, GameDeps, Info, Medal, MixPart, Overlay, SaveResult, Settings, Toast, Tool } from "./api";
import { FeedbackSender, blocker } from "./feedback";
import { TOOLS, toolHelp } from "./hud_text";
import { Selection } from "./selection";
import { shortPlaces } from "../map/shortage";
import { SAVE_KEY, loadContinuable, loadSettings, saveSettings, writeText } from "./storage";
import { takeUnseenNews } from "./news";
import { achievementsInPlay } from "./achievements";
import { campaignComplete, campaignState, countryLocked, lockTexts, finaleSeen, markFinaleSeen, type CampaignState } from "./campaign";
import { entryFor, loadHighscores, recordHighscore, type HighscoreEntry, type RecordResult } from "./highscores";
import { BOOM, LENGTH as BLESSING_LENGTH, SPEED as BLESSING_SPEED, bless, blessingDue, blessingSeen, markBlessingSeen, storageShare, type Blessing } from "./blessing";
import { countryName, dailyChallenge, dateText, isDailyDate, loadDaily, recordDaily, shareText, type DailyEntry } from "./daily";
import { score, type Score } from "./score";
import { simFromSnap, type ShareSnap } from "./share";
import * as Geo from "../sim/geo";
import { countryById } from "../sim/countries";
import * as Rules from "../sim/rules";
import { activeOn, incidentNote } from "../sim/incidents";
import * as Blackout from "../sim/blackout";
import { COUNTRY_EN, L, placeName } from "../i18n";
import { kindName, shownNodeName } from "./stats";
import { Telemetry, deviceOf } from "./telemetry";
import { lang } from "../i18n";
import { isPickableStyle } from "../scenery/styles";

/** Real seconds between autosaves while a game is open (menu.gd). Play-test 2:
 * after a hang the reload lost too much. An unchanged game is not written again. */
export const AUTOSAVE_SECONDS = 2.0;
/** A toast stays this long, then fades out over TOAST_FADE_SECONDS (hud.gd toast). */
export const TOAST_HOLD_SECONDS = 3.2;
export const TOAST_FADE_SECONDS = 0.6;
/** At most this many toasts at once; a new one pushes out the oldest. */
export const MAX_TOASTS = 3;
/** A medal (reached achievement) stays this long, real seconds; the UI fades it in its last half second. */
export const MEDAL_SECONDS = 5.0;
/** BroadcastChannel name for the save ownership between tabs. */
export const SAVE_CHANNEL = "energiewende.save";

export const START_MESSAGE = L("Pausiert: schau dir die Karte an, dann Leertaste oder 1×", "Paused: look at the map, then Space or 1×");
export const SHARE_BROKEN_MESSAGE = L("Der geteilte Link ist kaputt oder von einer anderen Version.", "The shared link is broken or from another version.");
/** Toast when a shared grid opens (the bar below says the rest). */
export function sharedMessage(snap: ShareSnap): string {
  return L(`Geteiltes Netz aus ${countryName(snap.c)}`, `Shared grid from ${countryName(snap.c)}`);
}
export const SHARE_UNSAVED_MESSAGE = L("Dein Spiel lässt sich gerade nicht speichern: das geteilte Netz öffnet erst danach.", "Your game can't be saved right now: the shared grid opens only after that.");
export const LOADED_MESSAGE = L("Spielstand geladen", "Game loaded");
export const SAVE_FAILED_MESSAGE = L("Speichern geht gerade nicht", "Saving doesn't work right now");
export const OTHER_TAB_MESSAGE = L("Spiel ist in einem anderen Tab offen: hier wird nicht mehr gespeichert", "Game is open in another tab: no more saving here");

/** Names of the power sources, in the order of PowerLine.Source. */
export const MIX_NAMES: readonly string[] = [L("Ökostrom (Wind, Sonne, Import)", "Green power (wind, sun, import)"), L("Speicher", "Storage"), L("Kohle", "Coal")];
export const MIX_COLORS: readonly string[] = [Config.C_GREEN, Config.C_STORAGE, Config.C_COAL];

/** A mix part's name. The third part is every plant that is not green: it was
 * called "Kohle" even for gas and nuclear (play-test 6), so it names the kinds
 * on this map. */
export function mixName(sim: Sim, i: number): string {
  if (i !== 2) return MIX_NAMES[i];
  const kinds: string[] = [];
  const has = (k: number) => [...sim.nodes.values()].some((n) => n.kind === k);
  if (has(K.COAL)) kinds.push(L("Kohle", "coal"));
  if (has(K.GAS)) kinds.push("Gas");
  if (has(K.NUCLEAR)) kinds.push(L("Atom", "nuclear"));
  if (kinds.length === 0 || kinds.length === 1 && has(K.COAL)) return MIX_NAMES[2];
  if (kinds.length === 1) return has(K.GAS) ? "Gas" : L("Atomkraft", "Nuclear");
  return L(`Kraftwerke (${kinds.join(", ")})`, `Power plants (${kinds.join(", ")})`);
}
/** "noch frei" in the line card: Color("e2d3b0"). */
export const C_FREE = "#e2d3b0";

/** Overlays that belong to the menu (menu.gd is_open): they pause the game and
 * take only Esc from the keyboard. */
const MENU_KINDS: ReadonlySet<Overlay["kind"]> = new Set(["start", "menu", "styles", "achievements", "credits", "privacy", "feedback", "highscores", "news", "briefing", "tour"]);

type Back = "start" | "menu" | "game" | "end";

interface Claim {
  at: number;
  tab: string;
}

type Channel = ReturnType<NonNullable<GameDeps["channel"]>>;

/** Changes with every build, delete, upgrade and undo (menu.gd action_signature). */
export function actionSignature(sim: Sim): string {
  return `${sim.nodes.size}|${sim.lines.size}|${sim.journal.length}|${sim._nextId}`;
}

/** "Gespeichert: Tag 3 von 7 · Modus A" on the start screen (menu.gd _describe). */
export function describeSave(s: Sim): string {
  const name = countryById(s.country)?.name ?? s.country;
  const day = Math.min(s.day(), Config.DAYS_TO_WIN);
  return L(`Gespeichert: Tag ${day} von ${Config.DAYS_TO_WIN} · ${name}`, `Saved: day ${day} of ${Config.DAYS_TO_WIN} · ${COUNTRY_EN[name] ?? name}`);
}

/** The numbers on the end screen (main.gd _stats_text). */
export function statsText(sim: Sim): string {
  const day = Math.min(sim.day(), Config.DAYS_TO_WIN);
  const green = roundi(sim.greenShare() * 100);
  const co2 = roundi(sim.co2Share() * 100);
  const curtailed = roundi(sim.totalCurtailed);
  const unserved = roundi(sim.totalUnserved);
  // Roadmap r4: switched off by Lastabwurf counts as not delivered in the score.
  const shed = roundi(sim.totalShed);
  const done = sim.achieved.length;
  const all = achievementsInPlay(sim).length;
  return L(
    `Erreicht: Tag ${day}\n` +
      `Ökostrom-Anteil: ${green} %\n` +
      `CO₂-Budget verbraucht: ${co2} %\n` +
      `Abgeregelter Ökostrom: ${curtailed} GWh\n` +
      `Nicht gelieferter Strom: ${unserved} GWh\n` +
      (shed > 0 ? `Lastabwurf: ${shed} GWh\n` : "") +
      `Erfolge: ${done} von ${all}`,
    `Reached: day ${day}\n` +
      `Green power share: ${green} %\n` +
      `CO₂ budget used: ${co2} %\n` +
      `Curtailed green power: ${curtailed} GWh\n` +
      `Unserved power: ${unserved} GWh\n` +
      (shed > 0 ? `Load shedding: ${shed} GWh\n` : "") +
      `Achievements: ${done} of ${all}`,
  );
}

function defaultDeps(): GameDeps {
  let storage: GameDeps["storage"] = null;
  try {
    // Reading the property itself throws where the browser blocks storage.
    storage = globalThis.localStorage ?? null;
  } catch {
    storage = null;
  }
  const channel: GameDeps["channel"] =
    typeof BroadcastChannel !== "undefined" ? (name) => new BroadcastChannel(name) as unknown as Channel : null;
  const f: typeof fetch =
    typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : () => Promise.reject(new Error("no fetch"));
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  const beacon = nav !== undefined && typeof nav.sendBeacon === "function" ? (url: string, body: Blob) => nav.sendBeacon(url, body) : null;
  const device = nav !== undefined ? deviceOf(nav as Navigator & { userAgentData?: { mobile?: boolean } }) : "desktop";
  return { storage, channel, fetch: f, feedbackUrl: Config.FEEDBACK_URL, random: Math.random, now: () => Date.now(), beacon, device };
}

export class Game implements GameApi {
  sim: Sim | null = null;
  readonly view: MapView;
  /** Active tool; "select" means nothing gets built. Mirrors selection.tool. */
  tool: Tool = "select";
  /** Index into Config.SPEEDS (0 = pause). */
  speed = 0;
  toasts: Toast[] = [];
  /** Waiting medals, the first one is on screen. */
  medals: Medal[] = [];
  private _nextMedalKey = 1;
  /** Achievement ids reached since the list was last opened. */
  private _unseen: string[] = [];
  info: Info = { title: "", body: "", mix: null };
  /** Play-test 4: the node to move; the next tap on the map is its new spot. */
  moving = -1;
  overlay: Overlay = { kind: "none" };
  statsOpen = false;
  statsTab = 0;
  settings: Settings;
  ownsSave = true;
  version = 0;
  /** Off for tests and screenshot runs that must not overwrite a real save. */
  autosave = true;
  /** A grid someone shared, on the board read-only (openShared); null otherwise. */
  shared: ShareSnap | null = null;

  selection = new Selection();
  dragFrom = -1;
  /** Play-test 5: where the pointer went while dragging a line (the bend
   * follows it), and F flips the bend on top of that. */
  private _dragTrail: Vec2[] = [];
  private _lastDragPos: Vec2 | null = null;
  private _bendFlip = false;
  hoverLine = -1;
  pendingCoal = -1;
  /** The gag in the Dunkelflaute (blessing.ts) while it plays; game time stands still. */
  blessing: Blessing | null = null;
  /** Switched on by main.ts, so tests and bots play without it. */
  blessingOn = false;
  /** ?schabi on a local server: comes again although this browser had it. */
  blessingAgain = false;

  /** The country card and the dark-lull card come by themselves (briefing.ts).
   * Switched on by main.ts, so tests and bots play without them. */
  briefingOn = false;
  /** Noon of day 1 passed: the lull card opens as soon as nothing is in hand. */
  private _lullCardDue = false;
  /** Notices the player closed in this game. */
  private _closedNotices = new Set<string>();

  private readonly deps: Required<GameDeps>;
  private readonly fb: FeedbackSender;
  private readonly listeners = new Set<() => void>();
  private _speedBeforePause = 2;
  /** Speed before the menu paused the game; menuPaused says it did. */
  private _menuSpeed = 0;
  private _menuPaused = false;
  private _lastState = "";
  /** Ended games already rated and recorded (see _recordEnd). */
  private readonly _recorded = new WeakMap<Sim, { score: Score; record: RecordResult; daily?: DailyEnd }>();
  private _nextToastId = 1;
  // Autosave (menu.gd tick / save_now).
  private _lastWritten = "";
  private _sinceSave = 0.0;
  private _seenState = "";
  private _seenActions = "";
  /** "Speichern geht gerade nicht" was shown and no write has worked since. */
  private _saveFailShown = false;
  // Save ownership between tabs.
  private readonly _tab: string;
  private _claim: Claim | null = null;
  private _channel: Channel | null = null;

  constructor(view: MapView, deps?: Partial<GameDeps>) {
    this.view = view;
    const d = { ...defaultDeps(), ...deps };
    this.deps = { ...d, now: d.now ?? (() => Date.now()), beacon: d.beacon ?? null, device: d.device ?? "desktop" };
    this.fb = new FeedbackSender(this.deps, () => this._changed());
    this.stats = new Telemetry({
      storage: this.deps.storage,
      fetch: this.deps.fetch,
      serverUrl: this.deps.feedbackUrl,
      random: this.deps.random,
      now: this.deps.now,
      beacon: this.deps.beacon,
      device: this.deps.device,
      lang: lang(),
    });
    this._tab = Array.from({ length: 4 }, () => Math.floor(this.deps.random() * 0x10000).toString(16).padStart(4, "0")).join("");
    if (this.deps.channel !== null) {
      try {
        this._channel = this.deps.channel(SAVE_CHANNEL);
        this._channel.onmessage = (e) => this._onChannel(e.data);
      } catch {
        this._channel = null; // without a channel every tab owns its save
      }
    }
    this.settings = loadSettings(this.deps.storage);
    this._openStart();
    // After an update, players who played before see what is new, once.
    const news = takeUnseenNews(this.deps.storage);
    if (news.length > 0) this.overlay = { kind: "news", back: "start", entries: news };
  }

  // --- Play statistics (telemetry.ts) ----------------------------------------------

  readonly stats: Telemetry;
  /** Player actions of the running day, e.g. { "place:wind": 3, undo: 1 }. */
  private _actions: Record<string, number> = {};
  /** Builds by quarter of the day ("h06": 6:00 to 12:00), for the statistics. */
  private _buildTimes: Record<string, number> = {};

  statsConsent(): "yes" | "no" | "ask" {
    return this.stats.consent;
  }

  setStatsConsent(yes: boolean): void {
    this.stats.setConsent(yes);
    // Said yes in the middle of a game: it counts from here on.
    if (yes && this.sim !== null && (this.sim.state === "running" || this.sim.state === "upgrade")) this._statsStart(true);
    this._changed();
  }

  leave(): void {
    this.stats.leave();
  }

  /** The player's random number for the privacy page, "" before the first event. */
  statsPlayer(): string {
    return this.stats.player;
  }

  private _statsStart(resumed: boolean): void {
    const sim = this.sim!;
    this._actions = {};
    this.stats.startSession({
      country: sim.country,
      mode: sim.mode === Config.Mode.TOKENS ? "A" : "B",
      daily: isDailyDate(sim.dailyDate),
      stars: sim.campaignStars,
      resumed,
      day: sim.day(),
    });
  }

  /** The finished day: what is on the map, how it went, what the player did. */
  private _statsDay(sim: Sim, finishedDay: number): void {
    const c = sim.builtCounts();
    let gas = 0;
    let gasOn = 0;
    const lines: Record<string, number> = {};
    for (const n of sim.nodes.values()) {
      if (n.kind === K.GAS) {
        gas += 1;
        if (n.gasOn) gasOn += 1;
      }
    }
    for (const l of sim.lines.values()) if (!l.auto) lines[Sim.lineKey(l.size)] = (lines[Sim.lineKey(l.size)] ?? 0) + 1;
    this.stats.track("day", {
      day: finishedDay,
      green: Math.round(sim.ecoShare * 100),
      co2: Math.round((sim.co2Used / Math.max(sim.co2Budget, 0.001)) * 100),
      built: { wind: c.wind, wind_sea: c.windSea, solar: c.solar, battery: c.battery, gas, gas_on: gasOn },
      lines,
      actions: this._actions,
      price: Math.round(sim.price()),
      build_times: this._buildTimes,
    });
    this._actions = {};
    this._buildTimes = {};
  }

  get feedback(): FeedbackStatus {
    return this.fb.status;
  }

  /** The browser keeps nothing (storage blocked): menu.gd shows a hint. */
  get storageBlocked(): boolean {
    return this.deps.storage === null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Closes the channel (page unload, tests). */
  dispose(): void {
    if (this._channel !== null) {
      this._channel.onmessage = null;
      this._channel.close();
      this._channel = null;
    }
    this.listeners.clear();
  }

  private _changed(): void {
    this.version += 1;
    for (const fn of [...this.listeners]) fn();
  }

  // --- Game flow --------------------------------------------------------------------

  startGame(mode: number, seed?: number, country?: string): void {
    const c = country ?? this.settings.country;
    // The finale's lock holds here, for every way into a new game (card, shared
    // grid, play again). A saved Spain game goes on: it was open once.
    const camp = campaignState(this.deps.storage);
    if (countryLocked(camp, c)) {
      const t = lockTexts(camp);
      this.toast(`${countryById(c)?.name}: ${t.rule} ${t.missing}`);
      if (this.sim === null) this._openStart();
      this._changed();
      return;
    }
    if (country !== undefined && country !== this.settings.country && countryById(country) !== null) {
      // Remember the pick for the next visit; a refused write only loses that.
      this.settings = { ...this.settings, country };
      saveSettings(this.deps.storage, this.settings);
    }
    // Before _claimSave writes this game: is it the player's first one?
    const tour = this.briefingOn && !this._tourDone && tourDue(this.deps.storage, c);
    const s = new Sim();
    // Kampagne (roadmap r8): the stars so far, read fresh from the highscores
    // (no second stored value); the sim turns them into the start bonus.
    s.campaignStars = camp.total;
    s.start(mode, seed ?? Math.floor(this.deps.random() * 2147483647), c);
    this._useSim(s, START_MESSAGE);
    this._statsStart(false);
    this._claimSave();
    // Every game begins with its country card; in the first one the tour
    // follows when the card closes (or at once if the card is switched off).
    if (tour) markTour(this.deps.storage, "open");
    this._openCountryCard();
    this._tourAfterCard = tour && this.overlay.kind === "briefing";
    if (tour && !this._tourAfterCard) this.startTour();
    this._changed();
  }

  /** The tour was finished or skipped on this page (also without storage). */
  private _tourDone = false;
  /** The first game's country card is open: the tour comes when it closes. */
  private _tourAfterCard = false;

  startTour(step = 0): void {
    if (this.sim === null || this.sim.state !== "running" || this.shared !== null) return;
    this._tourAfterCard = false;
    this.showOverlay({ kind: "tour", step });
  }

  tourStep(step: number): void {
    if (this.overlay.kind !== "tour" || !Number.isInteger(step) || step < 0 || step >= TOUR_STEPS.length) return;
    this.overlay = { kind: "tour", step };
    this._changed();
  }

  endTour(): void {
    if (this.overlay.kind !== "tour") return;
    this._tourDone = true;
    markTour(this.deps.storage, "done");
    this.resume();
  }

  /** Before a new game: what is different here, unless switched off for this country. */
  private _openCountryCard(): void {
    if (!this.briefingOn || this.sim === null || this.briefingHidden(this.sim.country)) return;
    this.showOverlay({ kind: "briefing", topic: "country", back: "game" });
  }

  briefingHidden(card: string): boolean {
    return briefingHidden(this.deps.storage, card);
  }

  setBriefingHidden(card: string, hidden: boolean): void {
    setBriefingHidden(this.deps.storage, card, hidden);
    this._changed();
  }

  get notice(): Notice | null {
    if (this.sim === null || this.shared !== null) return null;
    return currentNotice(this.sim, this._actions, this._closedNotices, this.briefingOn && !this.briefingHidden("lull"));
  }

  noticeAction(): void {
    const n = this.notice;
    if (n?.action === undefined || this._blocked() || this.sim === null) return;
    if (n.action.kind === "gas_on") {
      const r = this.sim.setAllGas(true);
      this.toast(r.ok ? r.label! : r.reason, !r.ok);
      this._changed();
      return;
    }
    this._closedNotices.add(n.id); // read now, so no reminder any more
    this.showOverlay({ kind: "briefing", topic: "lull", back: "game" });
  }

  closeNotice(): void {
    const n = this.notice;
    if (n !== null) this._closedNotices.add(n.id);
    this._changed();
  }

  /** Opens the dark-lull card at noon of day 1. The moment is the step over
   * noon, so a game loaded later that day does not show it again. It waits
   * while a line is drawn or a piece moved. */
  private _lullCardTick(sim: Sim, before: number): void {
    if (!this.briefingOn || sim.classicRules || sim.lullFrom < 0) return;
    if (before < LULL_CARD_AT && sim.hourTotal >= LULL_CARD_AT) this._lullCardDue = !this.briefingHidden("lull");
    if (!this._lullCardDue || sim.state !== "running" || this.overlay.kind !== "none" || this.dragFrom !== -1 || this.moving !== -1 || this.blessing !== null) return;
    this._lullCardDue = false;
    this.showOverlay({ kind: "briefing", topic: "lull", back: "game" });
  }

  /** Roadmap r7: the Herausforderung des Tages of `date` (the UI's local day).
   * Its country and seed come from the date alone; the player's last country
   * pick (settings) stays as it was. A string that is no date starts nothing. */
  startDaily(date: string): void {
    const ch = dailyChallenge(date);
    if (ch === null) return;
    const s = new Sim();
    s.start(Config.Mode.TOKENS, ch.seed, ch.country);
    s.dailyDate = ch.date;
    this._useSim(s, START_MESSAGE);
    this._statsStart(false);
    this.toast(
      L(
        `Herausforderung des Tages ${dateText(ch.date)}: heute für alle dasselbe Land, dieselbe Karte, dasselbe Wetter. Dein bestes Ergebnis von heute zählt.`,
        `Daily challenge ${dateText(ch.date)}: the same country, map and weather for everyone today. Your best result of the day counts.`,
      ),
    );
    this._claimSave();
    this._openCountryCard();
    this._changed();
  }

  /** Roadmap r7: the best games of that date's challenge, best first. */
  dailyBest(date: string): DailyEntry[] {
    return loadDaily(this.deps.storage, date);
  }

  /** "Weiterspielen" on the start screen: the save as it is now (another tab may have written it). */
  continueGame(): boolean {
    const s = loadContinuable(this.deps.storage);
    if (s === null) {
      if (this.sim === null) this._openStart();
      this._changed();
      return false;
    }
    this._useSim(s, LOADED_MESSAGE);
    this._statsStart(true);
    this._claimSave();
    // The page was closed in the middle of the tour.
    if (this.briefingOn && !this._tourDone && s.country === "de" && s.day() === 1 && tourOpen(this.deps.storage)) this.startTour();
    this._changed();
    return true;
  }

  /** Shows a grid someone shared (the #netz= code of a link), read-only.
   *
   * Writes nothing: the viewer's own save, highscores, badges and settings
   * stay as they are. This tab gives up the save without claiming it
   * (ownsSave false, no claim posted), so the autosave refuses and another
   * tab with the viewer's game keeps writing. Time never runs (_advancing),
   * so the shared sim cannot end and be recorded, and the map takes no
   * builds (_blocked). A broken or unknown code changes nothing but a toast. */
  openShared(snap: ShareSnap | null): boolean {
    const s = snap === null ? null : simFromSnap(snap);
    if (snap === null || s === null) {
      this.toast(SHARE_BROKEN_MESSAGE, true);
      this._changed();
      return false;
    }
    // A game of this tab is written first: it leaves the board next. If that
    // write fails the game stays (nothing of it may be lost for a look).
    if (this.sim !== null && this.shared === null && this.deps.storage !== null && this.saveNow() === "failed") {
      this.toast(SHARE_UNSAVED_MESSAGE, true);
      this._changed();
      return false;
    }
    this.ownsSave = false;
    this._claim = null;
    this.shared = snap;
    this._useSim(s, sharedMessage(snap));
    this.overlay = { kind: "shared" };
    this._changed();
    return true;
  }

  /** Leaves a shared grid. play: a new game in that country, unless a game of
   * the viewer's own is saved (then the start screen, where Weiterspielen and
   * a new game are both offered: a tap on "Selbst spielen" never overwrites
   * a save). */
  leaveShared(play: boolean): void {
    const snap = this.shared;
    if (snap === null) return;
    this.shared = null;
    this.sim = null;
    this.view.sim = null;
    this.overlay = { kind: "none" };
    if (play && loadContinuable(this.deps.storage) === null) {
      this.startGame(Config.Mode.TOKENS, undefined, snap.c);
      return;
    }
    if (play && countryById(snap.c) !== null && snap.c !== this.settings.country) {
      // The start screen shows the shared country picked.
      this.settings = { ...this.settings, country: snap.c };
      saveSettings(this.deps.storage, this.settings);
    }
    this._openStart();
    this._changed();
  }

  /** Puts a new or loaded sim on the board, paused. */
  private _useSim(s: Sim, message: string): void {
    // The map, camera and rules read the active country: the game's own, before anything draws.
    Geo.setCountry(s.country);
    if (this.sim !== null && this.sim !== s) this.sim.onAction = null;
    s.onAction = (what) => {
      this._actions[what] = (this._actions[what] ?? 0) + 1;
      // When on the day people build: does the price leave them something to do?
      if (what.startsWith("place:") || what.startsWith("build_line:")) {
        const part = `h${String(Math.floor(s.hourOfDay() / 6) * 6).padStart(2, "0")}`;
        this._buildTimes[part] = (this._buildTimes[part] ?? 0) + 1;
      }
    };
    this._buildTimes = {};
    this.sim = s;
    this.blessing = null;
    this._lullCardDue = false;
    this._tourAfterCard = false;
    this._closedNotices.clear();
    this.view.sim = s;
    this.medals = [];
    this._unseen = [];
    this.overlay = { kind: "none" };
    this._menuPaused = false;
    this._reopenStateOverlay();
    this.pendingCoal = -1;
    this._cancelDrag();
    // Start paused so the player can look at the map first.
    this.speed = 0;
    this.selection = new Selection();
    this._onToolSelected("select");
    this._setStatsOpen(this.statsOpen); // drops a highlight of the old game
    // A new game is saved at once (state seen for the first time).
    this._seenState = "";
    this._sinceSave = 0.0;
    this._updateInfo();
    this.toast(message);
  }

  /** The menu is up: time stands still, a pending question is dropped. */
  private _pauseForMenu(): void {
    if (this._menuPaused) return;
    this._menuSpeed = this.speed;
    this._menuPaused = true;
    this.pendingCoal = -1;
    this._cancelDrag();
    this.speed = 0;
  }

  /** After a load or the menu: the upgrade or end card comes back if the game
   * is in that state ("running" needs none). */
  private _reopenStateOverlay(): void {
    this._lastState = this.sim !== null && this.sim.state === "running" ? "running" : "";
  }

  private _isMenuOpen(): boolean {
    return MENU_KINDS.has(this.overlay.kind);
  }

  /** First screen: continue the saved game (if any), new game, credits, sound. */
  private _openStart(): void {
    if (this.sim !== null) {
      // During a game the start card is the mode choice for a new game.
      this.overlay = { kind: "start", canContinue: false, saveText: "" };
      return;
    }
    const saved = loadContinuable(this.deps.storage);
    this.overlay = { kind: "start", canContinue: saved !== null, saveText: saved === null ? "" : describeSave(saved) };
  }

  openMenu(): void {
    if (this.blessing !== null) return;
    if (this.sim === null || this._isMenuOpen() || this.shared !== null) return;
    this._pauseForMenu();
    this.overlay = { kind: "menu" };
    this._changed();
  }

  showOverlay(o: Overlay): void {
    switch (o.kind) {
      case "none":
        this.resume();
        return;
      // The game puts these up itself (day end, game end, coal question).
      case "upgrade":
      case "end":
      case "confirm":
      case "finale":
        return;
      case "start":
        if (this.sim !== null) this._pauseForMenu();
        this._openStart();
        this._changed();
        return;
      case "feedback":
        this.fb.reset();
        break;
      case "achievements":
        this._unseen = []; // looked at: the menu badge goes
        break;
    }
    if (this.sim !== null) this._pauseForMenu();
    this.overlay = o;
    this._changed();
  }

  /** Back to the game: the old speed if the menu paused it, and the evening or
   * end card again if the game is in that state. */
  resume(): void {
    if (this.sim === null) return;
    if (this.shared !== null) {
      this.overlay = { kind: "shared" };
      this._changed();
      return;
    }
    this.overlay = { kind: "none" };
    this.pendingCoal = -1;
    if (this._menuPaused) {
      this._menuPaused = false;
      this._setSpeed(this._menuSpeed);
    }
    this._reopenStateOverlay();
    if (this.sim.state !== this._lastState) this._onStateChanged();
    this._changed();
  }

  /** Esc, and "Zurück" on the menu's cards (menu.gd escape / feedback.gd go_back). */
  escape(): void {
    const o = this.overlay;
    switch (o.kind) {
      case "styles":
        // The first pick has its own button; Esc must not skip past it.
        if (o.first !== true) this.showOverlay({ kind: "menu" });
        return;
      case "tour":
        this.endTour();
        return;
      case "feedback":
      case "credits":
      case "privacy":
      case "achievements":
      case "highscores":
      case "news":
      case "briefing":
        this._goBack(o.back);
        if (o.kind === "briefing" && this._tourAfterCard) this.startTour();
        return;
      case "menu":
        if (this.sim !== null) this.resume();
        else this._goBack("start");
        return;
      case "start":
        // In a game the start card is the mode choice opened from the menu.
        this._goBack(this.sim !== null ? "menu" : "start");
        return;
      case "confirm":
        this.confirm(false);
        return;
      case "finale":
        this.closeFinale();
        return;
      case "upgrade":
        if (this.peeking) this.peek(false); // Esc brings the card back
        return;
      default:
        return;
    }
  }

  private _goBack(back: Back): void {
    if (this.sim === null) {
      this._openStart();
    } else if (back === "game" || back === "end") {
      this.resume();
      return;
    } else if (back === "menu") {
      this.overlay = { kind: "menu" };
    } else {
      this._openStart();
    }
    this._changed();
  }

  // --- Time -------------------------------------------------------------------------

  /** Whether game time runs this frame (not paused, no coal choice, no menu). */
  private _advancing(sim: Sim): boolean {
    return this.speed > 0 && sim.state === "running" && this.pendingCoal === -1 && this.blessing === null && !this._isMenuOpen() && this.shared === null;
  }

  /** How fast the power beads travel, as a factor of normal speed (play-test 4:
   * "at higher speed the power does not flow faster, that confuses"). They
   * stand still while game time stands still. */
  get flowRate(): number {
    const sim = this.sim;
    return sim !== null && this._advancing(sim) ? Config.SPEEDS[this.speed] : 0.0;
  }

  tick(dtSeconds: number): void {
    const dt = Math.max(0, dtSeconds);
    this._ageToasts(dt);
    this._ageMedals(dt);
    const sim = this.sim;
    if (sim === null) {
      this._changed();
      return;
    }
    this._blessingTick(sim, dt);
    const before = sim.hourTotal;
    if (this._advancing(sim)) {
      // A long frame (slow machine, or a tab in the background) must not turn
      // into hours of game time in one frame: the game just runs slower then.
      sim.advance(simHoursForFrame(dt, Config.SPEEDS[this.speed]));
    }
    for (const e of sim.events) {
      if (e.achievement !== undefined) this._addMedal(e.achievement);
      else this.toast(e.text);
      if (e.pos !== null) this.view.addPulse(e.pos);
    }
    sim.events.length = 0;
    if (sim.state !== this._lastState && !this._isMenuOpen()) this._onStateChanged();
    this._lullCardTick(sim, before);
    this.stats.tick(dt, this._advancing(sim) && sim.state === "running", sim.day());
    // After the step (menu.gd ticks before it): a day end is saved in the
    // frame it happens, builds and deletes since the last frame as well.
    this._autosaveTick(dt);
    this._updateInfo();
    this._changed();
  }

  /** Starts the gag when it is due, moves it on, and fills the storage at its
   * peak. The time is real time (a hidden tab catches up), like its sound. */
  private _blessingTick(sim: Sim, dt: number): void {
    const b = this.blessing;
    if (b === null) {
      if (this.blessingOn && this._advancing(sim) && this.overlay.kind === "none" && this.dragFrom === -1 && this.moving === -1 && blessingDue(sim) && (this.blessingAgain || !blessingSeen(this.deps.storage))) this.startBlessing();
      return;
    }
    b.t += dt * BLESSING_SPEED;
    if (!b.done && b.t >= BOOM) {
      b.done = true;
      this._giveBlessing(sim);
    }
    if (b.t >= BLESSING_LENGTH) this.blessing = null;
  }

  /** Fills the storage, saves the game, and only then remembers the gift for
   * good. If the page closes in between, the save has it (sim.blessed) and
   * only a later game shows it once more; the other order could lose it. */
  private _giveBlessing(sim: Sim): void {
    bless(sim);
    if (this.autosave) this.saveNow();
    markBlessingSeen(this.deps.storage);
  }

  /** The figure appears (blessingDue, or ?schabi on a local server). */
  startBlessing(): void {
    const sim = this.sim;
    if (sim === null || this.blessing !== null || sim.blessed || sim.state !== "running") return;
    this.blessing = { t: 0, before: Math.max(0, storageShare(sim)), done: false };
    this._changed();
  }

  /** Click or Esc: the gift is given at once, the figure leaves. */
  skipBlessing(): void {
    if (this.blessing === null) return;
    if (this.sim !== null && !this.blessing.done) this._giveBlessing(this.sim);
    this.blessing = null;
    this._changed();
  }

  private _onStateChanged(): void {
    const sim = this.sim!;
    this._lastState = sim.state;
    this._cancelDrag();
    switch (sim.state) {
      case "upgrade":
        this.pendingCoal = -1;
        this.overlay = { kind: "upgrade", finishedDay: sim.day() - 1 };
        this._statsDay(sim, sim.day() - 1);
        break;
      case "running":
        this.overlay = { kind: "none" };
        break;
      case "lost":
      case "won":
        this.pendingCoal = -1;
        this.overlay = this._withFinale(sim, { kind: "end", won: sim.state === "won", reason: sim.endReason, stats: statsText(sim), ...this._recordEnd(sim) });
        this._statsDay(sim, sim.day());
        this.stats.track("end", { won: sim.state === "won", day: sim.day(), reason: sim.endReason.slice(0, 120), score: this._recordEnd(sim).score.total, country: sim.country });
        void this.stats.flush();
        break;
    }
  }

  /** Rates the ended game and puts it in the local highscores, once per game:
   * the end can be shown again (feedback and back), and a second record of the
   * same Sim returns the first result instead of adding it twice. */
  private _recordEnd(sim: Sim): { score: Score; record: RecordResult; daily?: DailyEnd } {
    const done = this._recorded.get(sim);
    if (done !== undefined) return done;
    const s = score(sim);
    const id = Array.from({ length: 4 }, () => Math.floor(this.deps.random() * 0x10000).toString(16).padStart(4, "0")).join("");
    const entry = entryFor(id, s, this.deps.now(), sim.mode, sim.state === "won", sim.day(), sim.country);
    let out: { score: Score; record: RecordResult; daily?: DailyEnd };
    if (isDailyDate(sim.dailyDate)) {
      // Roadmap r7: a daily game goes only into its date's list, never into the
      // normal highscores (fixed seed: a different kind of game).
      const d: DailyEntry = { id, date: sim.dailyDate, score: entry.score, at: entry.at, won: entry.won, day: entry.day, country: sim.country };
      const r = recordDaily(this.deps.storage, d);
      out = { score: s, record: { rank: 0, saved: r.saved, list: [] }, daily: { ...r, date: d.date, share: shareText(d, countryName(d.country)) } };
    } else {
      out = { score: s, record: recordHighscore(this.deps.storage, entry) };
    }
    this._recorded.set(sim, out);
    return out;
  }

  /** The won game that completes the campaign gets the jury ceremony first,
   * once (campaign.ts). Runs after _recordEnd, so this game's star counts.
   * The seen-flag is written before the ceremony shows; a failed write only
   * lets it come again after the next won game. */
  private _withFinale(sim: Sim, end: Overlay): Overlay {
    if (sim.state !== "won" || isDailyDate(sim.dailyDate)) return end;
    const storage = this.deps.storage;
    if (finaleSeen(storage) || !campaignComplete(campaignState(storage))) return end;
    markFinaleSeen(storage);
    return { kind: "finale", then: end };
  }

  /** "Ehrung nochmal ansehen" in the campaign box, and closing the ceremony. */
  showFinale(): void {
    if (this.overlay.kind === "finale") return;
    this.overlay = { kind: "finale", then: this.overlay };
    this._changed();
  }

  closeFinale(): void {
    const o = this.overlay;
    if (o.kind !== "finale") return;
    this.overlay = o.then;
    this._changed();
  }

  /** Kampagne mit Sternen (roadmap r8): stars per country, next country, start bonus. */
  campaign(): CampaignState {
    return campaignState(this.deps.storage);
  }

  /** The local highscores, best first (menu and start screen). */
  highscores(country?: string): HighscoreEntry[] {
    return loadHighscores(this.deps.storage, country ?? this.sim?.country ?? this.settings.country);
  }

  private _setSpeed(i: number): void {
    this.speed = i;
    if (i > 0) this._speedBeforePause = i;
  }

  // --- Toasts -----------------------------------------------------------------------

  toast(text: string, danger = false): void {
    this.toasts.push({ id: this._nextToastId++, text, danger, age: 0 });
    while (this.toasts.length > MAX_TOASTS) this.toasts.shift();
    this._changed();
  }

  get medal(): Medal | null {
    return this.medals.length > 0 ? this.medals[0] : null;
  }

  unseenAchievements(): number {
    const sim = this.sim;
    if (sim === null) return 0;
    return this._unseen.filter((id) => sim.achieved.includes(id)).length;
  }

  private _addMedal(id: string): void {
    const a = Sim.achievement(id);
    if (a === null) return;
    const family = Config.ACHIEVEMENT_FAMILIES.find((f) => f.id === a.family);
    const shown = Rules.achievementFor(a);
    // Play-test 5: a reward that waits for the evening says so on the medal.
    const waits = this.sim !== null && this.sim.pendingRewards.includes(id);
    const reward = waits ? a.reward + L(" · kommt am Abend", " · arrives in the evening") : a.reward;
    this.medals.push({ key: this._nextMedalKey++, id, title: shown.title, tier: a.tier, reward, icon: family?.icon ?? "eco", age: 0 });
    if (!this._unseen.includes(id)) this._unseen.push(id);
    this._changed();
  }

  /** The first medal ages; one whose achievement was taken back (undo) goes at once. */
  private _ageMedals(dt: number): void {
    if (this.medals.length === 0) return;
    const sim = this.sim;
    const before = this.medals.length;
    this.medals = this.medals.filter((m) => sim !== null && sim.achieved.includes(m.id));
    // Behind an open sheet (the evening card comes with the green-day medal) it
    // waits, so it is seen once the sheet is gone.
    if (this.medals.length > 0 && this.overlay.kind === "none") {
      this.medals[0].age += dt;
      if (this.medals[0].age >= MEDAL_SECONDS) this.medals = this.medals.slice(1);
    }
    // Only a change of the line re-renders; the fade is a CSS animation.
    if (this.medals.length !== before) this._changed();
  }

  private _ageToasts(dt: number): void {
    if (this.toasts.length === 0) return;
    for (const t of this.toasts) t.age += dt;
    this.toasts = this.toasts.filter((t) => t.age < TOAST_HOLD_SECONDS + TOAST_FADE_SECONDS);
  }

  // --- Controls ---------------------------------------------------------------------

  /** Buttons under an open overlay cannot be reached (Godot: the overlay takes the mouse).
   * Peeking at the map from the evening card frees them: building still waits
   * for the running state, so only looking (info cards, tools) is possible. */
  private _blocked(): boolean {
    if (this.shared !== null) return true; // a shared grid is only looked at
    if (this.blessing !== null) return true; // the map waits while the figure is there
    return this.overlay.kind !== "none" && !this.peeking;
  }

  private _peek = false;

  /** True only while the evening card is up and folded away. */
  get peeking(): boolean {
    return this._peek && this.overlay.kind === "upgrade";
  }

  peek(on: boolean): void {
    if (this.overlay.kind !== "upgrade") return;
    this._peek = on;
    this._changed();
  }

  selectTool(t: Tool): void {
    if (this._blocked()) return;
    this._onToolSelected(t);
    this._changed();
  }

  private _onToolSelected(t: Tool): void {
    this.tool = this.selection.chooseTool(t);
    this._cancelDrag();
    this.moving = -1;
    this.view.placeExcept = -1;
    // main.gd:189-191 sets these from the requested tool; with the same tool
    // again (back to select) the zones stayed lit. Here: from the active tool.
    this.view.placeKind = PLACE_KINDS[this.tool] ?? -1;
    this.view.placePreview = {};
    this.view.showZoneKind = this.tool === "wind" ? K.WIND : this.tool === "solar" ? K.SOLAR : -1;
  }

  selectSpeed(i: number): void {
    if (this._blocked() || this.sim === null) return;
    if (!Number.isInteger(i) || i < 0 || i >= Config.SPEEDS.length) return;
    this._setSpeed(i);
    this._changed();
  }

  /** Space: pause, or back to the speed before the pause. */
  togglePause(): void {
    this.selectSpeed(this.speed > 0 ? 0 : this._speedBeforePause);
  }

  lineTrades(): Config.LineTrade[] {
    return this.sim === null ? [] : Rules.lineTrades(this.sim);
  }

  tradeLines(kind?: Config.LineTrade): void {
    if (this._blocked()) return;
    const sim = this.sim;
    if (sim === null || sim.state !== "running" || this.pendingCoal !== -1) return;
    const r = sim.tradeLines(kind);
    this.toast(r.ok ? r.label! : r.reason, !r.ok);
    this._changed();
  }

  infoAction(): void {
    if (this._blocked()) return;
    const sim = this.sim;
    if (sim === null || sim.state !== "running" || this.pendingCoal !== -1) return;
    const picked = sim.nodes.get(this.selection.node);
    if (this.moving !== -1) {
      this._endMove();
    } else if (picked !== undefined && sim.canShutDown(picked.id)) {
      this._askShutdown(picked.id);
    } else if (picked !== undefined && picked.kind === K.GAS && !sim.classicRules) {
      // Sven, 2026-12-17: gas on (before the storage) or standby.
      const r = sim.toggleGas(picked.id);
      this.toast(r.ok ? r.label! : r.reason, !r.ok);
    } else if (picked !== undefined && picked.kind === K.INDUSTRY && !sim.classicRules) {
      // Roadmap r4: Lastabwurf, no question first (it is the emergency brake).
      const r = sim.shedLoad(picked.id);
      this.toast(r.ok ? r.label! : r.reason, !r.ok);
    } else if (sim.canMoveNode(this.selection.node)) {
      this._beginMove(this.selection.node); // the banner over the map says what to do
    }
    this._updateInfo();
    this._changed();
  }

  /** The second button on a gas plant's card: all gas plants at once. */
  infoActionAll(): void {
    if (this._blocked()) return;
    const sim = this.sim;
    if (sim === null || sim.state !== "running" || this.pendingCoal !== -1 || this.moving !== -1) return;
    if (sim.nodes.get(this.selection.node)?.kind !== K.GAS) return;
    const target = sim.allGasTarget(this.selection.node);
    if (target === null) return;
    const r = sim.setAllGas(target.on);
    this.toast(r.ok ? r.label! : r.reason, !r.ok);
    this._updateInfo();
    this._changed();
  }

  moveDrag = false;

  get movingName(): string {
    const n = this.moving === -1 || this.sim === null ? undefined : this.sim.nodes.get(this.moving);
    return n === undefined ? "" : kindName(n.kind);
  }

  canDragMove(p: Vec2): boolean {
    const sim = this.sim;
    if (this._blocked() || sim === null || sim.state !== "running" || this.pendingCoal !== -1) return false;
    if (this.tool !== "select" || this.moving !== -1) return false;
    const n = this.view.nodeAt(p);
    return n !== -1 && sim.canMoveNode(n);
  }

  /** Henrik: the button alone was hard to understand. Grab the piece and drag
   * it: the same move as the card's button, ended by letting go. */
  startDragMove(p: Vec2): void {
    if (!this.canDragMove(p)) return;
    const n = this.view.nodeAt(p);
    this.selection.click(n, -1);
    this._beginMove(n);
    this.moveDrag = true;
    this._onMove(p);
    this._updateInfo();
    this._changed();
  }

  cancelMove(): void {
    if (this.moving === -1) return;
    this._endMove();
    this._updateInfo();
    this._changed();
  }

  private _beginMove(id: number): void {
    this._cancelDrag();
    const kind = this.sim!.nodes.get(id)!.kind;
    this.moving = id;
    this.view.placeKind = kind;
    this.view.placeExcept = id;
    this.view.placePreview = {};
    this.view.showZoneKind = kind === K.WIND || kind === K.SOLAR ? kind : -1;
  }

  /** Moves the piece to `pos` and says what happened; false if it cannot go there. */
  private _moveTo(pos: Vec2): boolean {
    const sim = this.sim!;
    const r = sim.moveNode(this.moving, pos);
    if (!r.ok) {
      this.toast(r.reason, true);
      this.view.placePreview = sim.movePreview(this.moving, pos);
      return false;
    }
    const back = r.drop.length;
    // One whole sentence per language and count (no German endings glued on).
    const text =
      back === 0
        ? L(`${r.label}: Trassen gehen mit`, `${r.label}: lines move along`)
        : back === 1
          ? L(`${r.label}: 1 Trasse passt nicht mehr, zurück im Vorrat`, `${r.label}: 1 line no longer fits, back in stock`)
          : L(`${r.label}: ${back} Trassen passen nicht mehr, zurück im Vorrat`, `${r.label}: ${back} lines no longer fit, back in stock`);
    this.toast(text, back > 0);
    this._endMove();
    return true;
  }

  /** Back to plain selecting; the moved (or not moved) node stays picked. */
  private _endMove(): void {
    this.moving = -1;
    this.moveDrag = false;
    this.view.placeKind = PLACE_KINDS[this.tool] ?? -1;
    this.view.placeExcept = -1;
    this.view.placePreview = {};
    this.view.showZoneKind = this.tool === "wind" ? K.WIND : this.tool === "solar" ? K.SOLAR : -1;
  }

  undo(): void {
    if (this._blocked()) return;
    const sim = this.sim;
    if (sim === null || sim.state !== "running" || this.pendingCoal !== -1) return;
    if (this.moving !== -1) this._endMove();
    this._cancelDrag();
    const r = sim.undo();
    this.toast(r.ok ? L("Zurückgenommen: ", "Undone: ") + r.label : r.reason, !r.ok);
  }

  undoLabel(): string {
    return this.sim === null ? "" : this.sim.undoLabel();
  }

  chooseUpgrade(index: number, supplyIndex: number, goal = "", uses: Readonly<Record<string, number>> = {}): void {
    const sim = this.sim;
    if (sim === null || this.overlay.kind !== "upgrade" || sim.state !== "upgrade") return;
    const card = sim.upgradeChoices[index];
    const supply = sim.supplyChoices[supplyIndex];
    sim.chooseUpgrade(index, supplyIndex, goal, uses);
    if (card !== undefined) this.stats.track("pick", { day: sim.day() - 1, card: card.id, supply: supply?.id ?? "", goal, uses: { ...uses } });
    this._peek = false; // the next evening card opens unfolded
    // At once, not next frame: a second click finds the card gone.
    if (sim.state !== this._lastState) this._onStateChanged();
    this._changed();
  }

  confirm(yes: boolean): void {
    if (this.overlay.kind !== "confirm") return;
    if (yes && this.pendingCoal !== -1 && this.sim !== null) this.sim.shutdownCoal(this.pendingCoal);
    this.pendingCoal = -1;
    this.overlay = { kind: "none" };
    this._changed();
  }

  toggleNumbers(): void {
    if (this._blocked() || this.sim === null) return;
    this.view.showAllNumbers = !this.view.showAllNumbers;
    this.toast(this.view.showAllNumbers ? L("Zahlen-Ansicht an", "Number view on") : L("Zahlen-Ansicht aus", "Number view off"));
  }

  setStatsOpen(open: boolean): void {
    if (this._blocked()) return;
    this._setStatsOpen(open);
    this._changed();
  }

  private _setStatsOpen(open: boolean): void {
    this.statsOpen = open && this.sim !== null;
    this.statsHover(-1, -1);
  }

  setStatsTab(i: number): void {
    if (!Number.isInteger(i) || i < 0 || i > 2) return;
    this.statsTab = i;
    this.statsHover(-1, -1);
    this._changed();
  }

  /** The mouse is over a row of the statistics window: light it up on the map. */
  statsHover(nodeId: number, lineId: number): void {
    this.view.focusNode = nodeId;
    this.view.focusLine = lineId;
  }

  /** A row in the statistics window was clicked: select it like on the map. */
  selectFromStats(nodeId: number, lineId: number): void {
    if (this._blocked() || this.sim === null) return;
    this._onToolSelected("select");
    this.selection.click(nodeId, lineId);
    this._updateInfo();
    this._changed();
  }

  showShortage(): void {
    if (this._blocked() || this.sim === null) return;
    const list = shortPlaces(this.sim);
    if (list.length === 0) return;
    // Pressed again while one of them is selected: the next one, so every
    // short place can be reached from the bar.
    const at = list.findIndex((s) => s.id === this.view.selectedNode);
    const pick = list[(at + 1) % list.length];
    this.selectFromStats(pick.id, -1);
    const n = this.sim.nodes.get(pick.id);
    if (n !== undefined) this.view.camera?.centerOn(n.pos.x, n.pos.y);
  }

  setDetails(on: boolean): void {
    this.settings = { ...this.settings, details: on };
    saveSettings(this.deps.storage, this.settings); // blocked storage: folded again next time
    this._changed();
  }

  setSound(on: boolean): void {
    this.settings = { ...this.settings, sound: on };
    saveSettings(this.deps.storage, this.settings);
    this._changed();
  }

  setStyle(styleId: string): void {
    if (!isPickableStyle(styleId)) {
      this.toast(L("Unbekannter Spielstil", "Unknown visual style"), true);
      return;
    }
    // On the first-visit chooser a click only tries the style on: the choice
    // counts when the button is pressed, so a reload before that asks again.
    const trying = this.overlay.kind === "styles" && this.overlay.first === true;
    this.settings = { ...this.settings, style: styleId, styleChosen: this.settings.styleChosen || !trying };
    if (!saveSettings(this.deps.storage, this.settings)) this.toast(SAVE_FAILED_MESSAGE, true);
    this._changed();
  }

  /** The card the first-visit style chooser stands in front of. */
  private _afterStyle: Overlay | null = null;

  /** Once, for everyone who never picked a style: choose before anything else.
   * main.ts calls this for real visits only, not for ?scenario=... states. */
  askStyleOnFirstVisit(): void {
    if (this.settings.styleChosen || (this.overlay.kind !== "start" && this.overlay.kind !== "news")) return;
    this._afterStyle = this.overlay;
    this.overlay = { kind: "styles", back: "menu", first: true };
    this._changed();
  }

  /** The chooser's button: keeps the style shown and goes on. */
  finishStylePick(): void {
    if (this.overlay.kind !== "styles" || this.overlay.first !== true) return;
    this.settings = { ...this.settings, styleChosen: true };
    if (!saveSettings(this.deps.storage, this.settings)) this.toast(SAVE_FAILED_MESSAGE, true);
    if (this._afterStyle !== null) this.overlay = this._afterStyle;
    else this._openStart();
    this._afterStyle = null;
    this._changed();
  }

  // --- Saving -----------------------------------------------------------------------

  /** Writes the save unless it would be the same as the last one (paused game). */
  saveNow(): SaveResult {
    const sim = this.sim;
    if (sim === null) return "unchanged";
    this._sinceSave = 0.0;
    this._seenActions = actionSignature(sim);
    if (!this.ownsSave || this.shared !== null) return "not_owner";
    const text = toJson(sim);
    if (text === this._lastWritten) return "unchanged";
    // One setItem: the whole save or (when it throws) the old one stays.
    if (!writeText(this.deps.storage, SAVE_KEY, text)) {
      if (!this._saveFailShown) {
        this._saveFailShown = true;
        this.toast(SAVE_FAILED_MESSAGE, true);
      }
      return "failed";
    }
    this._lastWritten = text;
    this._saveFailShown = false;
    return "saved";
  }

  /** menu.gd tick: a day end, a win or a loss and every build, delete and undo
   * are saved in the same frame, the rest every AUTOSAVE_SECONDS. */
  private _autosaveTick(dt: number): void {
    const sim = this.sim;
    if (sim === null || !this.autosave || this.shared !== null) return;
    this._sinceSave += dt;
    if (sim.state !== this._seenState) {
      this._seenState = sim.state;
      this.saveNow();
    } else if (actionSignature(sim) !== this._seenActions) {
      // Play-test 2: "a deleted solar park was still there" - a reload
      // brought back the save from before the delete.
      this.saveNow();
    } else if (this._sinceSave >= AUTOSAVE_SECONDS) {
      this.saveNow();
    }
  }

  /** This tab started or continued a game: it writes the save from now on, and
   * tells the other tabs. */
  private _claimSave(): void {
    this.ownsSave = true;
    if (this._channel === null) return;
    this._claim = { at: this.deps.now(), tab: this._tab };
    this._post();
  }

  private _post(): void {
    try {
      this._channel?.postMessage({ type: "claim", at: this._claim!.at, tab: this._claim!.tab });
    } catch {
      // A closed channel: nothing to tell.
    }
  }

  /** Total order of claims: later time first, the tab id breaks a tie, so two
   * tabs that claim at the same moment agree on one owner. */
  private static _newer(a: Claim, b: Claim): boolean {
    return a.at !== b.at ? a.at > b.at : a.tab > b.tab;
  }

  private _onChannel(data: unknown): void {
    if (data === null || typeof data !== "object") return;
    const m = data as Record<string, unknown>;
    if (m.type !== "claim" || typeof m.at !== "number" || typeof m.tab !== "string" || m.tab === this._tab) return;
    if (this._claim === null || !this.ownsSave) return; // no game here, or already given up
    const theirs: Claim = { at: m.at, tab: m.tab };
    if (Game._newer(theirs, this._claim)) {
      this.ownsSave = false;
      this.toast(OTHER_TAB_MESSAGE, true);
    } else {
      // An older tab claims after ours (it had not heard us): tell it again.
      this._post();
    }
  }

  // --- Feedback ---------------------------------------------------------------------

  feedbackBlocker(category: string, text: string): string {
    return blocker(category, text, this.deps.feedbackUrl);
  }

  sendFeedback(category: string, text: string): Promise<void> {
    return this.fb.send(category, text, this.sim);
  }

  /** The id the next send of the current message uses ("" = a new one). For tests. */
  get feedbackMessageId(): string {
    return this.fb.messageId;
  }

  // --- Map input ----------------------------------------------------------------------

  /** Map input reaches the game only while it runs and nothing covers the map. */
  private _mapInputOpen(): boolean {
    return !this._blocked() && this.sim !== null && this.sim.state === "running" && this.pendingCoal === -1;
  }

  /** Sven, 2026-12-17: back on the map from the evening card, hovering and
   * clicking did nothing (the game is not running then). Looking works now:
   * hover and the info cards; building still waits for the card. */
  private _lookOnly(): boolean {
    return this.peeking && this.sim !== null && this.pendingCoal === -1;
  }

  pointerMove(p: Vec2): void {
    if (this._lookOnly()) {
      const n = this.view.nodeAt(p);
      this.view.hoverNode = n;
      this.hoverLine = n === -1 ? this.view.lineAt(p) : -1;
      this._updateInfo();
      this._changed();
      return;
    }
    if (!this._mapInputOpen()) return;
    this._onMove(p);
    this._changed();
  }

  pointerDown(p: Vec2, button: number): void {
    if (this._lookOnly()) {
      if (button === 0) {
        const n = this.view.nodeAt(p);
        this.selection.click(n, n === -1 ? this.view.lineAt(p) : -1);
        this._updateInfo();
        this._changed();
      }
      return;
    }
    if (!this._mapInputOpen()) return;
    if (button === 0) {
      this._onLeftDown(p);
    } else if (button === 2) {
      this._cancelDrag();
      // Right click while moving: cancel, never demolish by surprise.
      if (this.moving !== -1) this._endMove();
      else this._demolishAt(p);
    }
    this._updateInfo();
    this._changed();
  }

  pointerUp(p: Vec2, button: number): void {
    if (!this._mapInputOpen() || button !== 0) return;
    this._onLeftUp(p);
    this._updateInfo();
    this._changed();
  }

  key(key: string): boolean {
    if (this.blessing !== null) {
      if (key !== "Escape") return false;
      this.skipBlessing();
      return true;
    }
    if (this._isMenuOpen()) {
      if (key !== "Escape") return false;
      this.escape();
      return true;
    }
    if (this.overlay.kind === "confirm") {
      if (key !== "Escape") return false;
      this.confirm(false);
      return true;
    }
    if (this._blocked() || this.sim === null) return false;
    if (key === " " || key === "Spacebar") {
      this.togglePause();
    } else if (key.length === 1 && ((key >= "1" && key <= "9") || "gGeEmM".includes(key))) {
      this.selectTool(TOOLS.find((t) => t.shortcut === key.toUpperCase())!.id);
    } else if (key === "0") {
      this.selectTool("select");
    } else if ((key === "f" || key === "F") && this.dragFrom !== -1) {
      // Play-test 5: flip the bend of the line being dragged.
      this._bendFlip = !this._bendFlip;
      if (this._lastDragPos !== null) this._onMove(this._lastDragPos);
      this._changed();
    } else if (key === "z" || key === "Z") {
      this.undo();
    } else if (key === "s" || key === "S") {
      this.setStatsOpen(!this.statsOpen);
    } else if (key === "Tab") {
      this.toggleNumbers();
    } else if (key === "Escape") {
      if (this.moving !== -1) {
        this._endMove();
      } else if (this.dragFrom !== -1) {
        this._cancelDrag();
      } else {
        this.selection.escape();
        this._onToolSelected("select");
      }
      this._updateInfo();
      this._changed();
    } else {
      return false;
    }
    return true;
  }

  private _lineSize(): number {
    return this.tool === "line_big" ? Config.LineSize.BIG : this.tool === "line_medium" ? Config.LineSize.MEDIUM : Config.LineSize.SMALL;
  }

  /** The bend the current drag asks for, from its trail and the F key. */
  private _dragBend(target: number): Geo.Bend {
    const sim = this.sim!;
    const a = sim.nodes.get(this.dragFrom)!.pos;
    const b = sim.nodes.get(target)!.pos;
    const fromTrail = Geo.bendFromTrail(a, b, this._dragTrail);
    return (this._bendFlip ? 1 - fromTrail : fromTrail) as Geo.Bend;
  }

  private _cancelDrag(): void {
    this._dragTrail = [];
    this._bendFlip = false;
    this._lastDragPos = null;
    this.dragFrom = -1;
    this.view.dragFrom = -1;
    this.view.dragPreview = {};
  }

  private _onMove(pos: Vec2): void {
    const sim = this.sim!;
    const view = this.view;
    const n = view.nodeAt(pos);
    view.hoverNode = n;
    this.hoverLine = n === -1 ? view.lineAt(pos) : -1;
    // A line tool over a smaller line: click upgrades it to the tool's size.
    const upgradable = (this.tool === "line_big" || this.tool === "line_medium") && this.hoverLine !== -1 && sim.upgradePreview(this.hoverLine, this._lineSize()).ok;
    view.hoverLine = this.tool === "demolish" || upgradable ? this.hoverLine : -1;
    view.hoverUpgrade = upgradable;
    if (this.dragFrom !== -1) {
      view.dragPos = pos;
      const last = this._dragTrail[this._dragTrail.length - 1];
      if (last === undefined || last.distanceTo(pos) > 4.0) this._dragTrail.push(pos);
      this._lastDragPos = pos;
      if (n !== -1 && n !== this.dragFrom) {
        const size = this._lineSize();
        view.dragPreview = { ...sim.linePreview(this.dragFrom, n, size, this._dragBend(n)), size };
      }
      else view.dragPreview = { reason: L("Ziel wählen", "Pick a target"), ok: false };
    }
    if (this.moving !== -1) {
      view.placePos = pos;
      view.placePreview = sim.movePreview(this.moving, pos);
    } else if (this.tool in PLACE_KINDS) {
      view.placePos = pos;
      view.placePreview = sim.placePreview(PLACE_KINDS[this.tool], pos);
    }
  }

  private _onLeftDown(pos: Vec2): void {
    const sim = this.sim!;
    const view = this.view;
    const n = view.nodeAt(pos);
    if (this.moving !== -1) {
      if (!this.moveDrag) this._moveTo(pos);
      return;
    }
    switch (this.tool) {
      case "select":
        this.selection.click(n, n === -1 ? view.lineAt(pos) : -1);
        break;
      case "line_small":
      case "line_medium":
      case "line_big":
        if (n === -1 && this.tool !== "line_small") {
          const l = view.lineAt(pos);
          if (l !== -1) {
            const old = sim.lines.get(l)!.size;
            const ru = sim.upgradeLine(l, this._lineSize());
            this.toast(ru.ok ? L(`Trasse aufgewertet: die ${Config.LINE_NAMES[old]} ist zurück im Vorrat`, `Line upgraded: the ${Config.LINE_NAMES_EN[old]} is back in stock`) : ru.reason, !ru.ok);
          }
        }
        if (n !== -1) {
          this.dragFrom = n;
          view.dragFrom = n;
          view.dragPos = pos;
          view.dragPreview = { reason: L("Ziel wählen", "Pick a target"), ok: false };
        }
        break;
      case "wind":
      case "solar":
      case "battery":
      case "hub":
      case "coal":
      case "gas":
      case "electrolyser": {
        const r = sim.place(PLACE_KINDS[this.tool], pos);
        if (!r.ok) this.toast(r.reason, true);
        view.placePreview = sim.placePreview(PLACE_KINDS[this.tool], pos);
        break;
      }
      case "buerger_pv":
        if (n !== -1) {
          const r2 = sim.applyBuergerPv(n);
          if (!r2.ok) this.toast(r2.reason, true);
        }
        break;
      case "demolish":
        this._demolishAt(pos);
        break;
    }
  }

  private _onLeftUp(pos: Vec2): void {
    if (this.moving !== -1 && this.moveDrag) {
      // Let go: moved there; let go on (or next to) the old place: nothing happens.
      const n = this.sim!.nodes.get(this.moving)!;
      if (pos.distanceTo(n.pos) < 8.0) this._endMove();
      else if (!this._moveTo(pos)) this._endMove();
      return;
    }
    if (this.dragFrom === -1) return;
    const target = this.view.nodeAt(pos);
    if (target !== -1 && target !== this.dragFrom) {
      const r = this.sim!.buildLine(this.dragFrom, target, this._lineSize(), this._dragBend(target));
      if (!r.ok) this.toast(r.reason, true);
    }
    this._cancelDrag();
  }

  /** The Strukturhilfe of this country (Polen: double), as text. */
  private _shutdownReward(): string {
    const aid = Rules.shutdownReward(this.sim!);
    const lines = aid.line_small;
    const winds = aid.wind;
    return L(
      `+${lines} ${lines > 1 ? "kleine Trassen" : "kleine Trasse"} und +${winds} ${winds > 1 ? "Windparks" : "Windpark"}`,
      `+${lines} small ${lines > 1 ? "lines" : "line"} and +${winds} ${winds > 1 ? "wind farms" : "wind farm"}`,
    );
  }

  /** Asks before an old coal plant goes off the grid (right-click or the card's button). */
  private _askShutdown(id: number): void {
    const blocked = this.sim!.shutdownBlocked();
    if (blocked !== "") {
      this.toast(blocked);
      return;
    }
    const node = this.sim!.nodes.get(id)!;
    const lines = this.sim!.classicRules
      ? L("seine Trassen kommen zurück in den Vorrat", "its lines come back to your stock")
      : L("die Trassen von der Karte gehen mit ihm, deine eigenen kommen zurück in den Vorrat", "the map's lines go with it, your own come back to your stock");
    this.pendingCoal = id;
    this._cancelDrag();
    this.overlay = {
      kind: "confirm",
      title: L(`${node.name} abschalten?`, `Shut down ${placeName(node.name)}?`),
      body: L(
        `Das Kraftwerk geht für immer vom Netz, ${lines}. Als Strukturhilfe bekommst du ${this._shutdownReward()}.${this.sim!.classicRules ? "" : ` Pro Tag geht nur ein Kraftwerk vom Netz. Der Strompreis steigt um ${Config.ctText(Config.PRICE_SHUTDOWN)} ct/kWh.`}\n\nReicht die Versorgung ohne ${node.kind === K.NUCLEAR ? "den Atomstrom" : "die Kohle"}?`,
        `The plant goes off the grid for good, ${lines}. As transition aid you get ${this._shutdownReward()}.${this.sim!.classicRules ? "" : ` Only one plant per day can go. The power price rises by ${Config.ctText(Config.PRICE_SHUTDOWN)} ct/kWh.`}\n\nIs the supply enough without the ${node.kind === K.NUCLEAR ? "nuclear power" : "coal"}?`,
      ),
    };
  }

  private _demolishAt(pos: Vec2): void {
    const sim = this.sim!;
    const n = this.view.nodeAt(pos);
    if (n !== -1) {
      const node = sim.nodes.get(n)!;
      if (sim.canShutDown(n)) {
        this._askShutdown(n);
      } else if (sim.canRemoveNode(n) && sim.demolishBlocked(-1, n) !== "") {
        this.toast(sim.demolishBlocked(-1, n), true);
      } else if (sim.canRemoveNode(n)) {
        if (sim.staysPut(node)) this.toast(L("Abgerissen: Kraftwerke kommen nicht in den Vorrat zurück. Mit Z rückgängig machen.", "Demolished: power plants do not come back to your stock. Undo with Z."));
        sim.removeNode(n);
      } else if (node.kind === K.HOUSING && node.rooftopPv > 0.001) {
        sim.removeBuergerPv(n);
      } else if (node.isConsumer()) {
        this.toast(L("Städte und Industrie kann man nicht abreißen", "Cities and industry can't be demolished"), true);
      }
      return;
    }
    const l = this.view.lineAt(pos);
    if (l !== -1) {
      if (sim.lines.get(l)!.auto) this.toast(L("Parkverbindung: verschwindet mit dem Park", "Park connection: goes away with the park"), true);
      else if (sim.demolishBlocked(l, -1) !== "") this.toast(sim.demolishBlocked(l, -1), true);
      else if (sim.otherPiece(sim.lines.get(l)!) !== null) this.toast(L("Abgerissen. Ein anderes Stück dieser Trasse steht noch: Sie kommt in den Vorrat zurück, wenn auch das letzte weg ist.", "Demolished. Another piece of this line still stands: it goes back to your stock when the last one is gone too."));
      sim.removeLine(l);
    }
  }

  // --- Info card ----------------------------------------------------------------------

  /** The card shows the last explicit choice (picked node/line or tool), never
   * what the mouse happens to hover: that was confusing in play-testing. */
  private _updateInfo(): void {
    const sim = this.sim;
    if (sim === null) return;
    const sel = this.selection;
    sel.forgetMissing(sim.nodes.has(sel.node), sim.lines.has(sel.line));
    this.view.selectedNode = sel.node;
    this.view.infoLine = this.hoverLine !== -1 ? this.hoverLine : sel.line;
    const src = sel.infoSource();
    if (src[0] === "node") {
      this.info = this._nodeInfo(sim.nodes.get(src[1])!);
    } else if (src[0] === "line") {
      this.info = this._lineInfo(sim.lines.get(src[1])!);
    } else {
      const h = toolHelp(src[1]);
      this.info = { title: h.title, body: h.text, mix: null };
    }
  }

  private _nodeInfo(n: PowerNode): Info {
    const sim = this.sim!;
    const f1 = (x: number): string => formatFixed(x, 1);
    const title = shownNodeName(n);
    let body = "";
    let mix: Info["mix"] = null;
    switch (n.kind) {
      case K.INDUSTRY:
      case K.HOUSING:
        body =
          n.kind === K.INDUSTRY
            ? sim.classicRules
              ? L("Industrie: braucht rund um die Uhr gleich viel Strom.", "Industry: needs the same power around the clock.")
              : L("Industrie: arbeitet am Tag (8 bis 17 Uhr am meisten), nachts läuft wenig.", "Industry: works by day (most from 8:00 to 17:00), little runs at night.")
            : sim.classicRules
              ? L("Wohngebiet: braucht abends am meisten, nachts weniger.", "Residential area: needs most in the evening, less at night.")
              : L("Wohngebiet: braucht abends gegen 19 Uhr am meisten, morgens etwas, nachts um 4 am wenigsten.", "Residential area: needs most around 19:00, some in the morning, least at 4:00 at night.");
        if (n.rooftopPv > 0.0) {
          // Play-test 2: it was not visible how much came from the roofs.
          const gross = sim.grossDemand(n);
          const roof = sim.rooftopNow(n);
          body += L(
            `\n\nBedarf: ${f1(gross)} GW\n· vom eigenen Dach (Bürger-PV): ${f1(Math.min(roof, gross))} GW\n· aus dem Netz: ${f1(n.demand)} GW, geliefert ${roundi(n.servedRatio() * 100)} %`,
            `\n\nDemand: ${f1(gross)} GW\n· from its own roofs (rooftop solar): ${f1(Math.min(roof, gross))} GW\n· from the grid: ${f1(n.demand)} GW, delivered ${roundi(n.servedRatio() * 100)} %`,
          );
          if (roof > gross + 0.05) body += L(`\nÜberschuss vom Dach ins Netz: ${f1(roof - gross)} GW`, `\nSurplus from the roofs to the grid: ${f1(roof - gross)} GW`);
          body += L(
            `\nBürger-PV: ${formatFixed(n.rooftopPv, 2)} GW Spitze (Abreißen nimmt sie wieder ab)`,
            `\nRooftop solar: ${formatFixed(n.rooftopPv, 2)} GW peak (Demolish takes it off again)`,
          );
        } else {
          body += L(
            `\n\nBedarf: ${f1(n.demand)} GW\nGeliefert: ${f1(n.delivered)} GW (${roundi(n.servedRatio() * 100)} %)`,
            `\n\nDemand: ${f1(n.demand)} GW\nDelivered: ${f1(n.delivered)} GW (${roundi(n.servedRatio() * 100)} %)`,
          );
        }
        if (!sim.classicRules) body += this._blackoutInfo(n);
        else if (n.pressure > 0.01) body += L(`\nBlackout-Gefahr: ${roundi(n.pressure * 100)} %`, `\nBlackout risk: ${roundi(n.pressure * 100)} %`);
        if (n.demand > 0.05 || (n.rooftopPv > 0.0 && sim.rooftopNow(n) > 0.05)) {
          // Play-test 3: which plants, not only which kind (they glow on the map too).
          const from = sim.origins(n.id);
          if (from.length > 0) {
            body += L("\n\nAus diesen Kraftwerken (leuchten auf der Karte):", "\n\nFrom these plants (they glow on the map):");
            for (const d of from.slice(0, 5)) body += `\n· ${this._where(sim.nodes.get(d[0])!)}: ${f1(d[1])} GW`;
          }
          body += L("\n\nWoher der Strom kommt:", "\n\nWhere the power comes from:");
          mix = this._consumerMix(n);
        }
        break;
      case K.COAL: {
        // Play-test 5: an old plant keeps a base load until it is shut down.
        const base = Rules.coalBase(sim, n);
        const share = Rules.coalBaseText();
        body = base > 0.0 && n.built
          ? L(
              `Eigenes Kohlekraftwerk: Es liefert zuerst ${share} seiner Leistung (${f1(base)} GW), erst danach kommen Wind und Sonne zum Zug. Der Rest ist Reserve. Jede GWh verbraucht CO₂-Budget.\n\nLiefert ${f1(n.produced)} von ${f1(n.available)} GW`,
              `Your own coal plant: it supplies ${share} of its power first (${f1(base)} GW); only then do wind and sun get their turn. The rest is reserve. Every GWh uses CO₂ budget.\n\nDelivers ${f1(n.produced)} of ${f1(n.available)} GW`,
            )
          : base > 0.0
          ? L(
              `Altes Kraftwerk: Es liefert zuerst ${share} seiner Leistung (${f1(base)} GW), erst danach kommen Wind und Sonne zum Zug. Das endet erst, wenn du es abschaltest. Jede GWh verbraucht CO₂-Budget.\n\nLiefert ${f1(n.produced)} von ${f1(n.available)} GW`,
              `Old plant: it supplies ${share} of its power first (${f1(base)} GW); only then do wind and sun get their turn. That only ends when you shut it down. Every GWh uses CO₂ budget.\n\nDelivers ${f1(n.produced)} of ${f1(n.available)} GW`,
            )
          : L(
              `Zuverlässig, aber jede GWh verbraucht CO₂-Budget. Läuft nur, wenn Ökostrom nicht reicht.\n\nLiefert ${f1(n.produced)} von ${f1(n.available)} GW`,
              `Reliable, but every GWh uses CO₂ budget. Only runs when green power is not enough.\n\nDelivers ${f1(n.produced)} of ${f1(n.available)} GW`,
            );
        if (n.lastDayShare >= 0.0) {
          const pct = roundi(n.lastDayShare * 100);
          body += L(`\nGestern lief es zu ${pct} % seiner Leistung.`, `\nYesterday it ran at ${pct} % of its power.`);
          // Play-test 6: "Wird kaum gebraucht" hid its evening reserve.
          if (n.lastDayPeak >= 0.0) body += L(` Am meisten: ${f1(n.lastDayPeak)} GW.`, ` At most: ${f1(n.lastDayPeak)} GW.`);
        }
        body += n.built
          ? sim.staysPut(n)
            ? L("\n\nSelbst gebaut und bleibt hier stehen. Rechtsklick: abreißen, es kommt nicht in den Vorrat zurück.", "\n\nBuilt by you, and it stays here. Right-click: demolish; it does not come back to your stock.")
            : L("\n\nSelbst gebaut. Rechtsklick: abreißen (ohne Strukturhilfe)", "\n\nBuilt by you. Right-click: demolish (no transition aid)")
          : L(`\n\nAbschalten bringt Strukturhilfe (${this._shutdownReward()}) und Punkte für den Kohleausstieg.`, `\n\nShutting it down pays transition aid (${this._shutdownReward()}) and coal phase-out points.`);
        if (!n.built && sim.shutdownBlocked() !== "") body += `\n${sim.shutdownBlocked()}`;
        break;
      }
      case K.GAS:
        body = L(
          `Flüssiggas (LNG): springt an, sobald Wind, Sonne, Speicher und Import nicht reichen, vor der Kohle. Halb so viel CO₂ wie Kohle, aber kein Ökostrom.\n\nLiefert ${f1(n.produced)} von ${f1(n.available)} GW`,
          `Liquefied gas (LNG): starts as soon as wind, sun, storage and import are not enough, before coal. Half the CO₂ of coal, but not green power.\n\nDelivers ${f1(n.produced)} of ${f1(n.available)} GW`,
        );
        if (!sim.classicRules) {
          body += n.gasOn
            ? L("\nEingeschaltet: läuft vor dem Speicher, der bleibt für später voll.", "\nSwitched on: runs before the storage, which stays full for later.")
            : L("\nBereitschaft: läuft erst, wenn der Speicher leer ist.", "\nStandby: runs only when the storage is empty.");
        }
        // Roadmap r3: hydrogen from the Elektrolyseure burns first.
        if (!sim.classicRules && sim.h2Stored > 0.05) {
          body += sim.nowH2Out > 0.05
            ? L(`\nLäuft gerade mit Wasserstoff: Ökostrom, kein CO₂ (noch ${formatFixed(sim.h2Stored, 0)} GWh).`, `\nRunning on hydrogen now: green power, no CO₂ (${formatFixed(sim.h2Stored, 0)} GWh left).`)
            : L(`\nWasserstoff bereit: ${formatFixed(sim.h2Stored, 0)} GWh, wird zuerst verbrannt.`, `\nHydrogen ready: ${formatFixed(sim.h2Stored, 0)} GWh, burned first.`);
        }
        break;
      case K.ELECTROLYSER:
        // Roadmap r3: Wasserstoff aus Überschuss.
        body = L(
          `Macht aus Ökostrom, der sonst abgeregelt würde, Wasserstoff. Nimmt erst, was Städte, Speicher und Export übrig lassen.\n\nNimmt gerade: ${f1(n.h2In)} von ${f1(Config.RATED[K.ELECTROLYSER])} GW\nWasserstoff im Land: ${formatFixed(sim.h2Stored, 0)} / ${formatFixed(Rules.h2Cap(sim), 0)} GWh (ein Speicher für alle: jeder Elektrolyseur macht ihn größer und füllt ihn schneller)\n\nGaskraftwerke verbrennen ihn zuerst: ohne CO₂ und als Ökostrom. Aus 10 GWh Überschuss werden ${formatFixed(10 * Config.H2_EFFICIENCY, 0)} GWh.`,
          `Turns green power that would be curtailed into hydrogen. Takes only what towns, storage and export leave over.\n\nTaking now: ${f1(n.h2In)} of ${f1(Config.RATED[K.ELECTROLYSER])} GW\nHydrogen in the country: ${formatFixed(sim.h2Stored, 0)} / ${formatFixed(Rules.h2Cap(sim), 0)} GWh (one store for all: every electrolyser makes it bigger and fills it faster)\n\nGas plants burn it first: CO₂-free and counted as green power. 10 GWh of surplus make ${formatFixed(10 * Config.H2_EFFICIENCY, 0)} GWh.`,
        );
        if (n.h2In < 0.05 && sim.h2Stored >= Rules.h2Cap(sim) - 0.05) body += L("\nDer Speicher ist voll.", "\nThe store is full.");
        else if (n.h2In < 0.05) body += L("\nGerade kein Überschuss hier: neben Parks bauen oder mit einer Trasse anschließen.", "\nNo surplus here right now: build it next to farms or connect it with a line.");
        break;
      case K.NUCLEAR: {
        const off = n.offDay > 0 && sim.day() === n.offDay;
        body = L(
          `CO₂-frei, aber kein Ökostrom. Ändert die Leistung nur um ${roundi(Rules.NUCLEAR_RAMP * 100)} % pro Stunde: der Mindestteil läuft vor Wind und Sonne, auch wenn ihn keiner braucht.\n\nLiefert ${f1(n.produced)} GW, läuft auf ${roundi(n.level * 100)} %`,
          `CO₂-free, but not green power. Changes its output by only ${roundi(Rules.NUCLEAR_RAMP * 100)} % per hour: the minimum part runs before wind and sun, even if nobody needs it.\n\nDelivers ${f1(n.produced)} GW, running at ${roundi(n.level * 100)} %`,
        );
        if (n.curtailed > 0.1) body += L(`\nUngenutzt: ${f1(n.curtailed)} GW (kann nicht so schnell herunter)`, `\nUnused: ${f1(n.curtailed)} GW (can't ramp down that fast)`);
        body += off
          ? L("\n\nHeute Revision: kein Strom.", "\n\nMaintenance today: no power.")
          : n.offDay > sim.day()
            ? L(`\n\nRevision an Tag ${n.offDay}.`, `\n\nMaintenance on day ${n.offDay}.`)
            : "";
        break;
      }
      case K.WIND:
      case K.SOLAR:
        body = L(
          `Standort-Ertrag: ${roundi(n.siteFactor * 100)} %\nVerfügbar: ${f1(n.available)} GW\nEingespeist: ${f1(n.produced)} GW\nAbgeregelt: ${f1(n.curtailed)} GW`,
          `Site yield: ${roundi(n.siteFactor * 100)} %\nAvailable: ${f1(n.available)} GW\nFed in: ${f1(n.produced)} GW\nCurtailed: ${f1(n.curtailed)} GW`,
        );
        if (n.curtailed > 0.2) body += L("\n\nDer Strom kommt nicht weg: mehr Trassen oder ein Speicher helfen.", "\n\nThe power can't get away: more lines or a storage help.");
        break;
      case K.BATTERY: {
        // "lädt".capitalize() in Godot: first letter upper case.
        const state =
          n.batteryFlow > 0.05 ? L("Lädt", "Charging") : n.batteryFlow < -0.05 ? L("Entlädt", "Discharging") : L("Wartet", "Waiting");
        const lossPct = formatFixed(Config.BATTERY_LOSS_PER_HOUR * 100, 1);
        const loss = sim.classicRules ? "" : L(` Verliert ${lossPct.replace(".", ",")} % je Stunde.`, ` Loses ${lossPct} % per hour.`);
        body = L(
          `Füllstand: ${formatFixed(n.stored, 0)} / ${formatFixed(Rules.batteryCapacity(n), 0)} GWh\n${state} mit ${f1(Math.abs(n.batteryFlow))} GW\n\nLädt nur mit Ökostrom-Überschuss.${loss}`,
          `Level: ${formatFixed(n.stored, 0)} / ${formatFixed(Rules.batteryCapacity(n), 0)} GWh\n${state} at ${f1(Math.abs(n.batteryFlow))} GW\n\nCharges only with surplus green power.${loss}`,
        );
        if (n.capacity > 0.0) body += L("\nPumpspeicher im Gebirge: fasst doppelt so viel.", "\nPumped storage in the mountains: holds twice as much.");
        break;
      }
      case K.IMPORT: {
        const perDay = formatFixed(sim.importDayGwh(), 1).replace(".0", "");
        body = L(
          `Ökostrom aus den Nachbarländern (Wind und Wasser). Liefert bis ${f1(Config.RATED[K.IMPORT])} GW, Tag und Nacht, aber heute nur ${perDay} GWh${sim.classicRules ? "" : " (jeden Tag mehr)"}. Läuft nach Wind, Sonne und Speicher, vor der Kohle.\n\nGerade: ${f1(n.produced)} GW\nHeute noch: ${formatFixed(n.stored, 0)} GWh (um Mitternacht wieder voll)`,
          `Green power from the neighbouring countries (wind and water). Delivers up to ${f1(Config.RATED[K.IMPORT])} GW, day and night, but only ${perDay} GWh today${sim.classicRules ? "" : " (more every day)"}. Runs after wind, sun and storage, before coal.\n\nNow: ${f1(n.produced)} GW\nLeft today: ${formatFixed(n.stored, 0)} GWh (full again at midnight)`,
        );
        if (!sim.classicRules) {
          body += L(
            `\n\nExport: Ökostrom, den keiner braucht, geht hierher statt abgeregelt zu werden (bis ${formatFixed(sim.exportDayGwh(), 0)} GWh pro Tag, gibt Punkte am Ende).\nGerade: ${f1(n.exported)} GW, heute noch ${formatFixed(n.exportLeft, 0)} GWh`,
            `\n\nExport: green power nobody needs goes here instead of being curtailed (up to ${formatFixed(sim.exportDayGwh(), 0)} GWh per day, scores points at the end).\nNow: ${f1(n.exported)} GW, ${formatFixed(n.exportLeft, 0)} GWh left today`,
          );
        }
        body += L("\n\nBraucht eine Trasse zu deinem Netz.", "\n\nNeeds a line to your grid.");
        break;
      }
      case K.HUB:
        body = L(
          "Verteilt kostenlos: Städte in der Nähe und Parks direkt daneben hängen ohne eigene Trasse daran. Auch neue Gebiete, die hier auftauchen.\n\nAußerdem Knotenpunkt für Abzweige und Umwege um Gebirge.",
          "Distributes for free: nearby cities and parks right next to it connect without their own line. New areas that show up here too.\n\nAlso a junction for branches and detours around mountains.",
        );
        break;
    }
    if (sim.canRemoveNode(n.id)) body += this._demolishText(-1, n.id);
    body += incidentNote(sim, n.id, false); // Roadmap r1
    if (this.moving === n.id) {
      return {
        title: L(`${n.name} verschieben`, `Move ${title}`),
        body: L(
          `${this.moveDrag ? "Zum neuen Ort ziehen und loslassen." : "Tippe auf den neuen Ort."} Die Trassen gehen mit; passt eine dort nicht mehr (Gebirge, Wasser), kommt sie zurück in den Vorrat.\n\nEsc oder Rechtsklick: abbrechen. Danach mit Z zurücknehmen.`,
          `${this.moveDrag ? "Drag to the new spot and let go." : "Tap the new spot."} The lines move along; if one no longer fits there (mountains, water), it goes back to your stock.\n\nEsc or right-click: cancel. Afterwards, undo with Z.`,
        ),
        mix: null,
        action: { label: L("Abbrechen", "Cancel"), tip: L("Bleibt, wo es ist", "Stays where it is") },
      };
    }
    const action = sim.canShutDown(n.id)
      ? {
          label: L("Abschalten", "Shut down"),
          tip: L("Für immer vom Netz, gegen Strukturhilfe. Fragt vorher nach.", "Off the grid for good, for transition aid. Asks first."),
        }
      : n.kind === K.INDUSTRY && !sim.classicRules
      ? this._shedAction(n)
      : n.kind === K.GAS && !sim.classicRules
      ? n.gasOn
        ? {
            label: L("Auf Bereitschaft", "Standby"),
            tip: L("Läuft dann erst, wenn der Speicher leer ist. Spart CO₂.", "Then runs only when the storage is empty. Saves CO₂."),
          }
        : {
            label: L("Einschalten", "Switch on"),
            tip: L("Läuft dann vor dem Speicher, damit der für den Abend voll bleibt. Kostet CO₂.", "Then runs before the storage, so that stays full for the evening. Costs CO₂."),
          }
      : sim.canMoveNode(n.id)
      ? {
          label: L("Verschieben", "Move"),
          tip: L(
            "An einen anderen Ort, die Trassen gehen mit. Schneller: das Bauwerk auf der Karte anfassen und ziehen.",
            "To another spot, the lines move along. Faster: grab the building on the map and drag it.",
          ),
        }
      : undefined;
    if (n.kind === K.WIND || n.kind === K.SOLAR || n.kind === K.COAL || n.kind === K.NUCLEAR || n.kind === K.GAS || n.kind === K.BATTERY || n.kind === K.IMPORT) {
      const dest = sim.destinations(n.id);
      if (dest.length > 0) {
        body += L("\n\nWohin der Strom geht (leuchtet auf der Karte):", "\n\nWhere the power goes (glows on the map):");
        for (const d of dest.slice(0, 5)) body += `\n· ${this._where(sim.nodes.get(d[0])!)}: ${f1(d[1])} GW`;
      }
    }
    const gas = n.kind === K.GAS ? sim.allGasTarget(n.id) : null;
    const actionAll =
      gas === null
        ? undefined
        : gas.on
        ? { label: L(`Alle ${gas.count} einschalten`, `Switch on all ${gas.count}`), tip: L("Alle Gaskraftwerke laufen dann vor dem Speicher. Kostet CO₂.", "All gas plants then run before the storage. Costs CO₂.") }
        : { label: L(`Alle ${gas.count} auf Bereitschaft`, `All ${gas.count} on standby`), tip: L("Alle Gaskraftwerke laufen dann erst, wenn der Speicher leer ist. Spart CO₂.", "All gas plants then run only when the storage is empty. Saves CO₂.") };
    return { title, body, mix, action, actionAll };
  }

  /** Roadmap r4: the blackout stage of a town or industry, and for industry
   * what Lastabwurf does. */
  private _blackoutInfo(n: PowerNode): string {
    const sim = this.sim!;
    let out = "";
    const pct = roundi(n.pressure * 100);
    const h = Blackout.hoursToBlackout(n);
    if (n.blackoutStage === Blackout.STAGE_RED) {
      out += Number.isFinite(h)
        ? L(`\nBlackout droht: noch ${Blackout.hoursText(h)}!`, `\nBlackout ahead: ${Blackout.hoursText(h)} left!`)
        : L(`\nBlackout-Gefahr ${pct} %, wird wieder weniger.`, `\nBlackout risk ${pct} %, falling again.`);
    } else if (n.blackoutStage === Blackout.STAGE_YELLOW) {
      out += L(
        `\nBlackout-Gefahr: ${pct} % (gelb). Ab ${roundi(Config.BLACKOUT_RED_PRESSURE * 100)} % wird es rot.`,
        `\nBlackout risk: ${pct} % (yellow). It turns red at ${roundi(Config.BLACKOUT_RED_PRESSURE * 100)} %.`,
      );
    }
    if (n.kind !== K.INDUSTRY) return out;
    const off = Blackout.shedLeft(sim, n);
    const wait = Blackout.cooldownLeft(sim, n);
    if (off > 0.0) {
      out += L(
        `\n\nLastabwurf: vom Netz, noch ${Blackout.hoursText(off)}. Die ${formatFixed(n.shedGw, 1)} GW gehen an andere, zählen aber als nicht geliefert.`,
        `\n\nLoad shedding: off the grid, ${Blackout.hoursText(off)} left. Its ${formatFixed(n.shedGw, 1)} GW go to others but count as not delivered.`,
      );
    } else if (wait > 0.0) {
      out += L(`\n\nLastabwurf wieder möglich in ${Blackout.hoursText(wait)}.`, `\n\nLoad shedding possible again in ${Blackout.hoursText(wait)}.`);
    } else {
      out += L(
        `\n\nLastabwurf: die Notbremse gegen einen Blackout. Die Industrie geht ${Config.SHED_HOURS} h vom Netz, ihr Strom geht an die Städte in der Nähe. Kostet Versorgungspunkte.`,
        `\n\nLoad shedding: the emergency brake against a blackout. The industry goes off the grid for ${Config.SHED_HOURS} h, its power goes to nearby cities. Costs supply points.`,
      );
    }
    return out;
  }

  /** Roadmap r4: the card button of an industry. */
  private _shedAction(n: PowerNode): { label: string; tip: string } {
    const sim = this.sim!;
    const off = Blackout.shedLeft(sim, n);
    const wait = Blackout.cooldownLeft(sim, n);
    const tip = L(
      `Nimmt die Industrie ${Config.SHED_HOURS} h vom Netz, damit eine Stadt den Strom bekommt. Zählt als nicht geliefert, danach ${Config.SHED_COOLDOWN_HOURS} h Pause.`,
      `Takes the industry off the grid for ${Config.SHED_HOURS} h so a city gets the power. Counts as not delivered, then a ${Config.SHED_COOLDOWN_HOURS} h break.`,
    );
    if (off > 0.0) return { label: L(`Vom Netz · noch ${Blackout.hoursText(off)}`, `Off the grid · ${Blackout.hoursText(off)} left`), tip };
    if (wait > 0.0) return { label: L(`Lastabwurf in ${Blackout.hoursText(wait)}`, `Load shedding in ${Blackout.hoursText(wait)}`), tip };
    return { label: L("Lastabwurf", "Shed load"), tip };
  }

  /** The power mix of a place as parts of its demand (they add up to 100 %). */
  private _consumerMix(n: PowerNode): { parts: MixPart[]; total: number } {
    const sim = this.sim!;
    const parts: MixPart[] = [];
    const part = (name: string, gw: number, total: number, color: string): MixPart => ({
      name,
      value: `${formatFixed(gw, 1)} GW · ${roundi((gw / Math.max(total, 0.001)) * 100)} %`,
      amount: gw,
      color,
    });
    // Shares of the whole demand, roofs included, so the parts add up to 100 %.
    let total = n.demand;
    if (n.rooftopPv > 0.0) {
      const roof = Math.min(sim.rooftopNow(n), sim.grossDemand(n));
      total = n.demand + roof;
      parts.push(part(L("Bürger-PV (eigenes Dach)", "Rooftop solar (own roof)"), roof, total, Config.C_SOLAR));
    }
    for (let i = 0; i < 3; i++) parts.push(part(mixName(sim, i), n.deliveredBy[i], total, MIX_COLORS[i]));
    const missing = Math.max(0.0, n.demand - n.delivered);
    if (missing > 0.05) parts.push(part(L("fehlt", "missing"), missing, total, Config.C_DANGER));
    return { parts, total };
  }

  /** A node's name for the line card. Parks the player built all share a
   * generic name, so they get the nearest named place: "Windpark bei Hamburg". */
  private _where(n: PowerNode): string {
    if (n.name !== (Config.KIND_NAMES[n.kind] ?? "")) return placeName(n.name);
    let best = "";
    let bestD = Infinity;
    for (const o of this.sim!.nodes.values()) {
      if (o.name === (Config.KIND_NAMES[o.kind] ?? "") || o.name === "") continue;
      const d = o.pos.distanceSquaredTo(n.pos);
      if (d < bestD) {
        bestD = d;
        best = o.name;
      }
    }
    if (best === "") return kindName(n.kind);
    return L(n.name + " bei " + best, `${kindName(n.kind)} near ${placeName(best)}`);
  }

  /** What demolishing takes off the Strompreis, or "" when nothing. */
  private _demolishText(lineId: number, nodeId: number): string {
    const ct = this.sim!.demolishCt(lineId, nodeId);
    return ct < 0.05 ? "" : L(`\n\nAbreißen senkt den Strompreis um ${Config.ctText(ct)} ct/kWh.`, `\n\nDemolishing lowers the power price by ${Config.ctText(ct)} ct/kWh.`);
  }

  private _lineInfo(l: PowerLine): Info {
    const sim = this.sim!;
    const f1 = (x: number): string => formatFixed(x, 1);
    // Play-test 4: "how is it decided whether an automatic link has 2.5 or
    // 7.5?" One rule now, and the card says it.
    const title = l.auto && !sim.classicRules ? L("Automatische Verbindung", "Automatic link") : Config.LINE_NAMES[l.size];
    const km = l.lengthPx * Config.KM_PER_PX;
    const flow = Math.abs(l.flow);
    let from = sim.nodes.get(l.a)!;
    let to = sim.nodes.get(l.b)!;
    if (l.flow < 0.0) [from, to] = [to, from];
    let body: string;
    let mix: Info["mix"] = null;
    const a = this._where(from);
    const b = this._where(to);
    if (flow < 0.05) body = L(`Gerade fließt kein Strom.\nZwischen ${a} und ${b}`, `No power flowing right now.\nBetween ${a} and ${b}`);
    else body = L(`Von: ${a}\nNach: ${b}\nFließt gerade: ${f1(flow)} von ${f1(l.capacity)} GW möglich`, `From: ${a}\nTo: ${b}\nFlowing now: ${f1(flow)} of ${f1(l.capacity)} GW possible`);
    body += L(`\nAuslastung: ${roundi(l.loadRatio() * 100)} %`, `\nLoad: ${roundi(l.loadRatio() * 100)} %`);
    const hub = sim.endsAtHub(l.a, l.b) && !sim.classicRules;
    // A storm (roadmap r1) sets the capacity to 0 for a while: the loss is the
    // line's own, as without the storm (else the card said "−100 % Verlust").
    const storm = activeOn(sim, "storm", l.id) !== null;
    const loss = roundi((1.0 - (storm ? sim.lineEfficiency(sim.effectiveSize(l), l.lengthPx, sim.endsAtHub(l.a, l.b)) : l.capacity / l.baseCapacity)) * 100);
    const hubMore = hub && !l.auto ? L(`, +${f1(Config.HUB_CAPACITY_BONUS)} GW durch Umspannwerk`, `, +${f1(Config.HUB_CAPACITY_BONUS)} GW from substation`) : "";
    body += L(
      `\nLänge: ${roundi(km)} km (−${loss} % Verlust${hub ? ", halbiert durch Umspannwerk" : ""}${hubMore})`,
      `\nLength: ${roundi(km)} km (−${loss} % loss${hub ? ", halved by substation" : ""}${hubMore})`,
    );
    if (l.auto && !sim.classicRules) {
      body += L(
        `\n\nKostenlos: Parks, Speicher und Umspannwerke nah beieinander verbinden sich selbst, immer wie eine mittlere Trasse (${f1(Config.LINE_CAPACITY[Config.LineSize.MEDIUM])} GW vor Verlust).`,
        `\n\nFree: farms, storage and substations close together connect by themselves, always like a middle line (${f1(Config.LINE_CAPACITY[Config.LineSize.MEDIUM])} GW before loss).`,
      );
    }
    body += this._demolishText(l.id, -1);
    if (l.loadRatio() >= 0.97) body += L("\n\nEngpass! Eine zweite Trasse oder eine große Trasse hilft.", "\n\nBottleneck! A second line or a big line helps.");
    body += incidentNote(sim, l.id, true); // Roadmap r1
    if (flow >= 0.05) {
      body += L("\n\nWas die Trasse transportiert:", "\n\nWhat the line carries:");
      const by = lineMix(l);
      const parts: MixPart[] = [];
      for (let i = 0; i < 3; i++) {
        if (by[i] > 0.05) parts.push({ name: mixName(sim, i), value: `${f1(by[i])} GW · ${roundi((by[i] / flow) * 100)} %`, amount: by[i], color: MIX_COLORS[i] });
      }
      const free = Math.max(0.0, l.capacity - flow);
      if (free > 0.05) parts.push({ name: L("noch frei", "still free"), value: `${f1(free)} GW`, amount: free, color: C_FREE });
      mix = { parts, total: l.capacity };
    }
    return { title, body, mix };
  }
}
