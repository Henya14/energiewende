// The right column: top buttons (menu.gd _build_top_bar, stats_panel.gd's
// button), the statistics window (stats_panel.gd), the toasts (hud.gd toast)
// and the info card with its mix bar (hud.gd _build_info, mix_bar.gd).
// Toasts live here, beside the map: in Godot they covered München and the
// southern cities.
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { GameApi, Info, Medal, Toast } from "../game/api";
import * as Config from "../sim/config";
import { L, lang } from "../i18n";
import { PICKABLE_STYLES, getStyleName } from "../scenery/styles";
import { BadgeIcon } from "./card_icon";
import { fitFontSize } from "../game/hud_text";
import { ACHIEVEMENTS_ROW_TIP, BUTTON_TIP, EMPTY_TEXT, ROW_TIP, type StatsRow, TABS, tabRows } from "../game/stats";
import { measureText } from "./measure";
import { layoutMix } from "./mix_layout";
import { TOP_TIPS } from "./texts";
import { ShareButton } from "./share";

/** Inner width of the info card (Config.INFO_CARD 266 minus padding). */
export const INFO_TEXT_W = 238;

export function TopButtons({ game, fullscreen }: { game: GameApi; fullscreen: boolean }) {
  const inGame = game.sim !== null;
  return (
    <div class="topbuttons">
      <span class="style-pick">
      <select class="btn style-select" aria-label={L("Spielstil", "Visual style")} value={game.settings.style}
        onChange={(e) => {
          game.setStyle(e.currentTarget.value);
          // Leave the field, or the number keys would pick styles instead of tools.
          e.currentTarget.blur();
        }}>
        {PICKABLE_STYLES.map((s) => <option key={s.id} value={s.id}>{getStyleName(s, lang())}</option>)}
      </select>
      </span>
      {inGame && <ShareButton game={game} look="top" />}
      {fullscreen && (
        <button class="btn" data-tip={TOP_TIPS.fullscreen} onClick={toggleFullscreen}>
          {L("Vollbild", "Fullscreen")}
        </button>
      )}
      <button class="btn" data-tip={TOP_TIPS.feedback} onClick={() => game.showOverlay({ kind: "feedback", back: inGame ? "game" : "start" })}>
        Feedback
      </button>
      <button class="btn" data-tip={TOP_TIPS.credits} onClick={() => game.showOverlay({ kind: "credits", back: inGame ? "game" : "start" })}>
        Credits
      </button>
      <button class="btn" data-tip={TOP_TIPS.menu} disabled={!inGame} onClick={() => game.openMenu()}>
        <span class="sheet-icon icon-menu" aria-hidden="true" />{L("Menü", "Menu")}
      </button>
      {/* Play-test 4: "put the achievements at the top right, not in the menu". */}
      {inGame && (
        <button class="btn" data-tip={TOP_TIPS.achievements} onClick={() => game.showOverlay({ kind: "achievements", back: "game" })}>
          <span class="sheet-icon icon-trophy" aria-hidden="true" />{L("Erfolge", "Achievements")}
          <UnseenDot n={game.unseenAchievements()} />
        </button>
      )}
      {inGame && (
        <button class={game.statsOpen ? "btn on" : "btn"} data-tip={BUTTON_TIP} onClick={() => game.setStatsOpen(!game.statsOpen)}>
          <span class="sheet-icon icon-stats" aria-hidden="true" />{L("Statistik", "Stats")}
        </button>
      )}
    </div>
  );
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

/** Stable key of a row: the element (and its hover) stays while the numbers change. */
export function rowKey(r: StatsRow): string {
  return `${r.title}|${r.node ?? -1}|${r.line ?? -1}`;
}

/** True when a click on the row does something (a place, a line, the achievements). */
export function rowClickable(r: StatsRow): boolean {
  return r.action === "achievements" || (r.node ?? -1) !== -1 || (r.line ?? -1) !== -1;
}

/** Statistics window: tabs and rows. `refresh` changes twice a second
 * (stats_panel.gd REFRESH_SECONDS), so the rows are not rebuilt every frame. */
export function StatsPanel({ game, refresh, onPicked }: { game: GameApi; refresh: number; onPicked?: () => void }) {
  const sim = game.sim;
  const tab = game.statsTab;
  const rows = useMemo(() => (sim !== null ? tabRows(sim, tab) : []), [sim, tab, refresh]);

  const light = (node: number, line: number): void => {
    game.view.focusNode = node;
    game.view.focusLine = line;
  };
  // A closed window, another tab or another game drops the highlight.
  useEffect(() => {
    light(-1, -1);
    return () => light(-1, -1);
  }, [tab, sim]);

  return (
    <div class="card stats">
      <div class="stats-tabs">
        {TABS.map((t, i) => (
          <button key={t} class={tab === i ? "btn on" : "btn"} onClick={() => game.setStatsTab(i)}>
            {t}
          </button>
        ))}
      </div>
      <div class="stats-list">
        {rows.length === 0 && EMPTY_TEXT[tab] !== "" && <div class="srow soft">{EMPTY_TEXT[tab]}</div>}
        {rows.map((r) => {
          const key = rowKey(r);
          const link = rowClickable(r);
          const node = r.node ?? -1;
          const line = r.line ?? -1;
          const isPlace = node !== -1 || line !== -1;
          return (
            <div key={key} class={link ? "srow link" : "srow"} data-tip={r.action === "achievements" ? ACHIEVEMENTS_ROW_TIP : isPlace ? ROW_TIP : undefined}
              onPointerEnter={isPlace ? () => light(node, line) : undefined}
              onPointerLeave={
                isPlace
                  ? () => {
                      if (game.view.focusNode === node && game.view.focusLine === line) light(-1, -1);
                    }
                  : undefined
              }
              onClick={
                !link
                  ? undefined
                  : r.action === "achievements"
                    ? () => game.showOverlay({ kind: "achievements", back: "game" })
                    : () => {
                        game.selectFromStats(node, line);
                        onPicked?.();
                      }
              }>
              <div class="srow-top">
                <span class="srow-title">{r.title}</span>
                <span class="srow-value" style={r.alert ? { color: "var(--danger)" } : undefined}>
                  {r.value}
                </span>
              </div>
              {r.sub !== undefined && r.sub !== "" && <div class="srow-sub">{r.sub}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ToastItem({ t }: { t: Toast }) {
  // The fade is a CSS animation: started once, at the toast's age, so it runs
  // smoothly without re-rendering every frame.
  const [delay] = useState(() => -t.age);
  return (
    <div class={t.danger ? "toast danger" : "toast"} style={{ animationDelay: `${delay}s` }}>
      {t.text}
    </div>
  );
}

/** "1" on the menu button: achievements reached since the list was last opened. */
export function UnseenDot({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span class="unseen-dot" aria-label={L(`${n} neue Erfolge`, n === 1 ? "1 new achievement" : `${n} new achievements`)}>
      {n}
    </span>
  );
}

/** A reached achievement, big over the map (play-test 4: toasts were missed).
 * Keyed by medal.key, so the next one starts its own animation. */
export function MedalBanner({ medal }: { medal: Medal | null }) {
  if (medal === null) return null;
  const tier = Config.TIER_NAMES[medal.tier] ?? "";
  return (
    <div key={medal.key} class={`medal t${medal.tier}`} role="status" aria-live="polite">
      <BadgeIcon icon={medal.icon} tier={medal.tier} size={46} />
      <div class="medal-text">
        <div class="medal-kicker">{L("Erfolg erreicht", "Achievement unlocked")} · {tier}</div>
        <div class="medal-title">{medal.title}</div>
        <div class="medal-reward">{medal.reward}</div>
      </div>
    </div>
  );
}

/** The game keeps at most three and drops them when faded (game.ts _ageToasts).
 * `latestOnly` (phones): only the newest, a thin strip that never covers much. */
export function Toasts({ toasts, latestOnly = false }: { toasts: readonly Toast[]; latestOnly?: boolean }) {
  const shown = latestOnly ? toasts.slice(-1) : toasts;
  return (
    <div class={latestOnly ? "toasts latest" : "toasts"} aria-live="polite">
      {shown.map((t) => (
        <ToastItem key={t.id} t={t} />
      ))}
    </div>
  );
}

export function MixBar({ mix, width = INFO_TEXT_W }: { mix: NonNullable<Info["mix"]>; width?: number }) {
  const lay = layoutMix(mix.parts, mix.total, width, measureText);
  if (mix.parts.length === 0) return null;
  return (
    <div>
      <div class="mix-bar">
        {lay.segments.map((s, i) => (
          <div key={i} class={s.hatch ? "mix-seg hatch" : "mix-seg"} style={{ width: `${s.share * 100}%`, backgroundColor: s.color }} />
        ))}
      </div>
      <div class="mix-rows">
        {lay.rows.map((r, i) => (
          <div key={i} class={`mix-row ${r.tone}`}>
            <span class={r.hatch ? "swatch hatch" : "swatch"} style={{ backgroundColor: r.color }} />
            <span class="mix-label">{r.label}</span>
            {r.hint !== "" && <span class="mix-hint">{r.hint}</span>}
            <span class="mix-value">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** `width`: inner text width in CSS px (the phone layouts are not 266 wide). */
export function InfoCard({ info, width = INFO_TEXT_W, bare = false, onAction, onActionAll, children }: { children?: ComponentChildren; info: Info; width?: number; bare?: boolean; onAction?: () => void; onActionAll?: () => void }) {
  if (info.title === "") return null;
  // Play-testing: "Hochtemperaturseile" broke mid-word. A long word makes
  // the text smaller instead (hud.gd _wrap_words).
  const size = fitFontSize((w, s) => measureText(w, s, 700), info.body, width, 12, 10);
  return (
    <div class={bare ? "info" : "card info"}>
      <div class="info-head">
        <h3>{info.title}</h3>
        {info.action !== undefined && onAction !== undefined && (
          <button class="btn info-action" data-tip={info.action.tip} onClick={onAction}>
            {info.action.label}
          </button>
        )}
      </div>
      {info.actionAll !== undefined && onActionAll !== undefined && (
        <button class="btn info-action info-all" data-tip={info.actionAll.tip} onClick={onActionAll}>
          {info.actionAll.label}
        </button>
      )}
      {children}
      {info.body !== "" && (
        <div class="info-body" style={size !== 12 ? { fontSize: `${size}px` } : undefined}>
          {info.body}
        </div>
      )}
      {info.mix !== null && <MixBar mix={info.mix} width={width} />}
    </div>
  );
}
