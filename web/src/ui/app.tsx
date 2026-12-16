// The page: left panel | balance bar over the map canvas | right column, and
// the overlays above. main.ts renders <App> again when the RenderScheduler
// says so; the canvas element stays the same across renders.
import { useState } from "preact/hooks";
import type { GameApi } from "../game/api";
import { BalanceBar } from "./balance_bar";
import { LeftPanel } from "./left_panel";
import { Overlays } from "./overlays";
import { InfoCard, StatsPanel, Toasts, TopButtons } from "./right_column";

export interface AppProps {
  game: GameApi;
  /** Changes twice a second: the statistics rows are rebuilt then. */
  refresh: number;
  /** The Fullscreen API exists (the "Vollbild" button). */
  fullscreen: boolean;
  /** Start with the balance bar's help open (?barhelp). */
  helpOpen?: boolean;
}

export function App({ game, refresh, fullscreen, helpOpen = false }: AppProps) {
  const [help, setHelp] = useState(helpOpen);
  const [drawer, setDrawer] = useState(false);
  return (
    <div class="ew-root">
      <aside class="ew-left">
        <LeftPanel game={game} />
      </aside>
      <main class="ew-center">
        <BalanceBar sim={game.sim} helpOpen={help} setHelpOpen={setHelp} />
        <div class="ew-stage">
          <canvas aria-label="Karte" />
        </div>
      </main>
      <button class="btn ew-drawer-toggle" onClick={() => setDrawer(!drawer)} aria-expanded={drawer}>
        {drawer ? "Schließen" : "Info"}
      </button>
      <aside class={drawer ? "ew-right open" : "ew-right"}>
        <TopButtons game={game} fullscreen={fullscreen} />
        {game.statsOpen && game.sim !== null && <StatsPanel game={game} refresh={refresh} />}
        <Toasts toasts={game.toasts} />
        <InfoCard info={game.info} />
      </aside>
      <Overlays game={game} />
    </div>
  );
}
