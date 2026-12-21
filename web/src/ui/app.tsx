// The page, in one of three layouts (layout.ts):
//  - desktop: left panel | balance bar over the map canvas | right column;
//  - portrait phone: status strip, balance bar, map (toast strip on top,
//    info sheet at the bottom), tool bar;
//  - landscape phone: tool rail | map | status, balance bar, info card.
// The overlays sit above. main.ts renders <App> again when the
// RenderScheduler says so; the canvas element stays the same across renders
// and layouts: it is always the first child of .ew-stage, the second child of
// the root's <main> (the slot before it may be empty, never removed).
import { useState } from "preact/hooks";
import type { GameApi } from "../game/api";
import { L } from "../i18n";
import { NoticeBanner } from "./briefing";
import { BalanceBar } from "./balance_bar";
import { KeyStats } from "./key_stats";
import { useLayout } from "./layout";
import { LeftPanel } from "./left_panel";
import { Overlays } from "./overlays";
import { InfoSheet, StatsSheet, StatusBlock, StatusStrip, ToolBar } from "./phone";
import { ToolPrice } from "./price_chart";
import { INFO_TEXT_W, InfoCard, MedalBanner, StatsPanel, Toasts, TopButtons } from "./right_column";
import { useUiStyleArt } from "./style_art";

export interface AppProps {
  game: GameApi;
  /** Changes twice a second: the statistics rows are rebuilt then. */
  refresh: number;
  /** The Fullscreen API exists (the "Vollbild" button). */
  fullscreen: boolean;
  /** Start with the balance bar's help open (?barhelp). */
  helpOpen?: boolean;
}

/** Inner text width of the info card in the landscape status column. */
const COLUMN_TEXT_W = 214;

export function App({ game, refresh, fullscreen, helpOpen = false }: AppProps) {
  const [help, setHelp] = useState(helpOpen);
  const layout = useLayout();
  const art = useUiStyleArt(game.settings.style);
  const desktop = layout === "desktop";
  const portrait = layout === "portrait";
  const landscape = layout === "landscape";
  const bar = <BalanceBar sim={game.sim} helpOpen={help} setHelpOpen={setHelp} compact={!desktop} details={game.settings.details} setDetails={(on) => game.setDetails(on)} onShow={() => game.showShortage()} />;
  return (
    <div ref={art.root} class={`ew-root ${layout}`} data-style={game.settings.style}>
      {art.failed && <div class="style-art-error" role="alert">{L("Stilgrafiken konnten nicht geladen werden.", "Style artwork could not be loaded.")}</div>}
      <aside class="ew-left">{desktop ? <LeftPanel game={game} /> : portrait ? <StatusStrip game={game} /> : <ToolBar game={game} rail />}</aside>
      <main class="ew-center">
        {!landscape && <KeyStats sim={game.sim} look={desktop ? "top" : "phone"} />}
        {landscape ? null : bar}
        <div class="ew-stage">
          <canvas aria-label={L("Karte", "Map")} />
          <MedalBanner medal={game.medal} />
          {game.moving !== -1 && <MoveBanner game={game} touch={!desktop} />}
          {game.moving === -1 && game.medal === null && <NoticeBanner game={game} />}
          {/* While moving, the banner takes the toast's place at the top. */}
          {portrait && game.moving === -1 && game.notice === null && <Toasts toasts={game.toasts} latestOnly />}
          {portrait && <InfoSheet game={game} />}
        </div>
      </main>
      <aside class="ew-right">
        {desktop && <TopButtons game={game} fullscreen={fullscreen} />}
        {desktop && game.statsOpen && game.sim !== null && <StatsPanel game={game} refresh={refresh} />}
        {desktop && <Toasts toasts={game.toasts} />}
        {desktop && <InfoCard info={game.info} onAction={() => game.infoAction()} onActionAll={() => game.infoActionAll()}><ToolPrice game={game} width={INFO_TEXT_W} /></InfoCard>}
        {landscape && <StatusBlock game={game} />}
        {landscape && <KeyStats sim={game.sim} look="phone" />}
        {landscape && bar}
        {landscape && (
          <div class="ph-info">
            <InfoCard info={game.info} width={COLUMN_TEXT_W} onAction={() => game.infoAction()} onActionAll={() => game.infoActionAll()}><ToolPrice game={game} width={COLUMN_TEXT_W} /></InfoCard>
          </div>
        )}
        {landscape && <Toasts toasts={game.toasts} latestOnly />}
        {portrait && <ToolBar game={game} rail={false} />}
      </aside>
      {!desktop && game.statsOpen && game.sim !== null && <StatsSheet game={game} refresh={refresh} />}
      <Overlays game={game} phone={!desktop} fullscreen={fullscreen} />
    </div>
  );
}

/** While a piece is being moved: what to do now, in words (Henrik: moving
 * by the card's button alone was hard to understand). */
function MoveBanner({ game, touch }: { game: GameApi; touch: boolean }) {
  const name = game.movingName;
  return (
    <div class="move-banner" role="status">
      <span>
        {game.moveDrag
          ? L(`${name}: zum neuen Platz ziehen, dort loslassen`, `${name}: drag to the new spot, let go there`)
          : touch
            ? L(`${name} verschieben: tippe auf den neuen Platz`, `Move ${name}: tap the new spot`)
            : L(`${name} verschieben: klicke auf den neuen Platz`, `Move ${name}: click the new spot`)}
      </span>
      {!game.moveDrag && (
        <button class="btn" onClick={() => game.cancelMove()}>
          {L("Abbrechen", "Cancel")}
        </button>
      )}
    </div>
  );
}
