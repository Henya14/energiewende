// The contract between the game logic (src/game, port of main.gd, selection.gd,
// menu.gd's save logic, feedback.gd's rules) and the HTML interface (src/ui).
// The UI only reads this state and calls these methods; it never changes the
// sim directly. Everything here runs without a browser, so it is tested in Node.
import type { BriefingTopic, Notice } from "./briefing";
import type { ShareSnap } from "./share";
import type { MapView } from "../map/map_view";
import type { NewsEntry } from "./news";
import type { Sim } from "../sim/sim";
import type { Vec2 } from "../sim/vec2";
import type { LineTrade } from "../sim/config";
import type { HighscoreEntry, RecordResult } from "./highscores";
import type { DailyEntry, DailyRecordResult } from "./daily";
import type { CampaignState } from "./campaign";
import type { Score } from "./score";

/** Tools in the order of Hud.TOOLS; the number keys 1-9 pick them, 0 = select. */
export type Tool =
  | "select" | "line_small" | "line_medium" | "line_big" | "wind" | "solar" | "battery" | "hub" | "buerger_pv" | "coal" | "gas" | "electrolyser" | "demolish";

export interface Toast {
  id: number;
  text: string;
  danger: boolean;
  /** Real seconds since the toast came up (the UI fades it out). */
  age: number;
}

/** Play-test 4: "Erfolge sollen mehr aufmerksam sein". A reached achievement
 * comes up as a big medal over the map instead of a toast. */
export interface Medal {
  /** Counts up, so a new medal restarts the UI animation. */
  key: number;
  /** The achievement's id. */
  id: string;
  title: string;
  /** 1 bronze, 2 silver, 3 gold. */
  tier: number;
  reward: string;
  /** The badge family's icon (BadgeIcon). */
  icon: string;
  /** Real seconds since it came up. */
  age: number;
}

/** One coloured part of the mix bar in the info card (main.gd _consumer_mix / _line_info). */
export interface MixPart {
  name: string;
  /** e.g. "1.2 GW · 40 %" */
  value: string;
  amount: number;
  /** css colour, e.g. "#4f9a8a" */
  color: string;
}

export interface Info {
  title: string;
  body: string;
  mix: { parts: MixPart[]; total: number } | null;
  /** A button on the card ("Verschieben", "Abbrechen"): game.infoAction(). */
  action?: { label: string; tip: string };
  /** A second button ("Alle 4 auf Bereitschaft"): game.infoActionAll(). */
  actionAll?: { label: string; tip: string };
}

/** What covers the map (hud.gd overlays and menu.gd screens). */
export type Overlay =
  | { kind: "none" }
  /** Start screen: mode choice; `canContinue` when a save exists. */
  | { kind: "start"; canContinue: boolean; saveText: string }
  /** In-game menu (Esc / "Menü"): resume, new game, save, sound, achievements, credits. */
  | { kind: "menu" }
  /** Day end: sim.upgradeChoices / sim.supplyChoices / sim.ecoShare / sim.ecoTier / sim.ecoCo2. */
  | { kind: "upgrade"; finishedDay: number }
  | { kind: "confirm"; title: string; body: string }
  /** `score`/`record`: the rating and its place in the local highscores. */
  | { kind: "end"; won: boolean; reason: string; stats: string; score: Score; record: RecordResult; daily?: DailyEnd }
  | { kind: "achievements"; back: "start" | "menu" | "game" }
  | { kind: "highscores"; back: "start" | "menu" }
  | { kind: "credits"; back: "start" | "menu" | "game" }
  | { kind: "privacy"; back: "start" | "menu" }
  | { kind: "styles"; back: "menu"; first?: boolean }
  /** "Was ist neu" after an update (news.ts). */
  | { kind: "news"; back: "start" | "menu"; entries: readonly NewsEntry[] }
  | { kind: "feedback"; back: "start" | "menu" | "game" | "end" }
  /** The guided first game (tour.ts), one lit part of the page at a time. */
  | { kind: "tour"; step: number }
  /** What is different in this country, or the dark lull explained (briefing.ts). */
  | { kind: "briefing"; topic: BriefingTopic; back: "game" }
  /** The campaign's jury ceremony (campaign.ts FINALE_RANK). `then`: what comes
   * back when it closes (the game's end card, or the start screen). */
  | { kind: "finale"; then: Overlay }
  /** Looking at a grid someone shared (Game.openShared): the map, read-only. */
  | { kind: "shared" };

/** Roadmap r7: the end of a Herausforderung des Tages. It goes only into the
 * daily list (`record` is then empty), and `share` is the text to copy. */
export interface DailyEnd extends DailyRecordResult {
  date: string;
  share: string;
}

export type FeedbackStatus =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "error"; message: string };

export interface Settings {
  sound: boolean;
  /** The box over the map is folded open (legend, export and so on). */
  details: boolean;
  /** Country picked last on the start screen (countries/index.ts). */
  country: string;
  /** Visual style ID (scenery/styles.ts STYLES). */
  style: string;
  /** False until the player has picked a style once (first-visit chooser). */
  styleChosen: boolean;
}

/** Result of writing the save (localStorage can be full or blocked). */
export type SaveResult = "saved" | "unchanged" | "failed" | "not_owner";

export interface GameApi {
  readonly sim: Sim | null;
  readonly view: MapView;
  readonly tool: Tool;
  /** Closes the first-visit style chooser. */
  finishStylePick(): void;
  /** Speed index into Config.SPEEDS; 0 = paused. */
  readonly speed: number;
  readonly toasts: readonly Toast[];
  /** The medal on screen now, or null; more wait in line behind it. */
  readonly medal: Medal | null;
  /** Achievements reached since the player last looked at the list (menu badge). */
  unseenAchievements(): number;
  readonly info: Info;
  /** The node being moved (its new spot is the next tap on the map), or -1. */
  readonly moving: number;
  /** The move was started by dragging the piece (not by the card's button):
   * it ends where the pointer is let go. */
  readonly moveDrag: boolean;
  /** Name of what is being moved, for the banner ("Windpark"); "" when nothing. */
  readonly movingName: string;
  /** True if a drag that starts at `p` would move a built piece (select tool). */
  canDragMove(p: Vec2): boolean;
  /** Starts moving the piece at `p` by dragging it. */
  startDragMove(p: Vec2): void;
  /** Ends a move without moving (banner "Abbrechen", lost pointer). */
  cancelMove(): void;
  readonly overlay: Overlay;
  readonly statsOpen: boolean;
  readonly statsTab: number;
  readonly settings: Settings;
  readonly feedback: FeedbackStatus;
  /** False while another tab owns the save (this tab stops autosaving and says so). */
  readonly ownsSave: boolean;
  /** Increases whenever anything the UI shows may have changed. */
  readonly version: number;
  /** Called after every change (the UI schedules a render). Returns unsubscribe. */
  subscribe(fn: () => void): () => void;

  /** One frame: advance the sim at the current speed, toasts, overlays, info card, autosave. */
  tick(dtSeconds: number): void;

  // Game flow
  /** A new game; `country` defaults to the one picked last (settings.country). */
  startGame(mode: number, seed?: number, country?: string): void;
  continueGame(): boolean;
  openMenu(): void;
  /** Esc / back inside overlays (menu.gd escape). */
  escape(): void;
  resume(): void;
  showOverlay(o: Overlay): void;
  /** A grid someone shared, shown read-only (share.ts); null in a normal game. */
  readonly shared?: ShareSnap | null;
  /** Leaves a shared grid: play that country yourself, or back to the start screen. */
  leaveShared?(play: boolean): void;
  /** The campaign's jury ceremony: replay from the campaign box, and close. */
  showFinale?(): void;
  closeFinale?(): void;

  /// Controls
  selectTool(t: Tool): void;
  selectSpeed(i: number): void;
  togglePause(): void;
  undo(): void;
  undoLabel(): string;
  /** The info card's button: start moving the picked node, or stop moving. */
  infoAction(): void;
  infoActionAll(): void;
  /** Lines from the inventory for one of the next size (play-test 4/5).
   * Without a kind: the first trade the rules offer. */
  tradeLines(kind?: LineTrade): void;
  /** The line trades on offer, for the buttons. */
  lineTrades(): LineTrade[];
  /** `goal`: tomorrow's research; `uses`: what finished goals become (Sim.chooseUpgrade). */
  chooseUpgrade(index: number, supplyIndex: number, goal?: string, uses?: Readonly<Record<string, number>>): void;
  /** The evening card folded away to look at the map (Henrik: "Wie sieht
   * meine Karte aus? Was will ich jetzt haben?"). Only while it is up. */
  readonly peeking: boolean;
  peek(on: boolean): void;
  confirm(yes: boolean): void;
  toggleNumbers(): void;
  setStatsOpen(open: boolean): void;
  setStatsTab(i: number): void;
  /** A row in the statistics panel: pick it like on the map. */
  selectFromStats(nodeId: number, lineId: number): void;
  /** "Zeigen" in the balance bar: select the place that lacks most power; again
   * selects the next one (map/shortage.ts decides who is short). */
  showShortage(): void;
  setSound(on: boolean): void;
  setDetails(on: boolean): void;
  setStyle(styleId: string): void;
  saveNow(): SaveResult;

  /** Feedback (feedback.gd): sends once per message id; a retry after a failure reuses it. */
  feedbackBlocker(category: string, text: string): string;
  sendFeedback(category: string, text: string): Promise<void>;

  /** The notice over the map (briefing.ts), or null; its button, and closing it. */
  readonly notice: Notice | null;
  noticeAction(): void;
  closeNotice(): void;
  /** "Don't show again" of a briefing card ("de", ..., "lull"). */
  briefingHidden(card: string): boolean;
  setBriefingHidden(card: string, hidden: boolean): void;

  /** The tour (tour.ts): from the welcome (0) or a step, to a step, and out of it. */
  startTour(step?: number): void;
  tourStep(step: number): void;
  endTour(): void;

  // Map input, in design coordinates (MapView space). button: 0 left, 2 right.
  pointerMove(p: Vec2): void;
  pointerDown(p: Vec2, button: number): void;
  pointerUp(p: Vec2, button: number): void;
  /** A key from KeyboardEvent.key; returns true when the game used it. */
  key(key: string): boolean;

  toast(text: string, danger?: boolean): void;

  // Optional additions (src/game/game.ts implements them).
  /** True when the browser blocks storage: nothing is kept (menu.gd shows a hint). */
  readonly storageBlocked?: boolean;
  /** The mouse is over a statistics row: light that node or line up on the map (-1, -1 = none). */
  statsHover?(nodeId: number, lineId: number): void;
  /** The local highscores, best first (game/highscores.ts). */
  highscores?(country?: string): HighscoreEntry[];
  /** Roadmap r7: starts the Herausforderung des Tages of `date` ("YYYY-MM-DD",
   * the UI's local day): its country and seed (game/daily.ts). */
  startDaily?(date: string): void;
  /** Roadmap r7: the best games of that date's challenge, best first. */
  dailyBest?(date: string): DailyEntry[];
  /** Kampagne mit Sternen: stars per country, the next country, the start bonus (game/campaign.ts). */
  campaign?(): CampaignState;
  /** Play statistics (telemetry.ts): "ask" until the player answered. */
  statsConsent?(): "yes" | "no" | "ask";
  setStatsConsent?(yes: boolean): void;
  /** This browser's random player number (privacy page), "" if none. */
  statsPlayer?(): string;
  /** The tab hides or closes: waiting statistics go out by beacon. */
  leave?(): void;
  /** Closes the BroadcastChannel and drops the subscribers (page unload, tests). */
  dispose?(): void;
}

/** What the game needs from the outside; tests pass fakes. */
export interface GameDeps {
  /** localStorage, or null when the browser blocks it (the game runs without saving). */
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  /** new BroadcastChannel(name), or null where it does not exist. */
  channel: ((name: string) => { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null; close(): void }) | null;
  fetch: typeof fetch;
  feedbackUrl: string;
  /** Seed for new games and message ids. */
  random: () => number;
  /** Milliseconds clock for the save ownership between tabs (default Date.now). */
  now?: () => number;
  /** navigator.sendBeacon for the play statistics on leaving, or null. */
  beacon?: ((url: string, body: Blob) => boolean) | null;
  /** Touch screen or not, for the play statistics. */
  device?: "phone" | "desktop";
}

// src/game/game.ts exports: class Game implements GameApi,
// constructor(view: MapView, deps?: Partial<GameDeps>).
