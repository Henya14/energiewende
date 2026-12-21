// When the interface re-renders. The game bumps GameApi.version on every
// tick (the clock, the meters and the info card's numbers move all the
// time), so the version alone would re-render the DOM 60 times a second.
// Instead: at once when something discrete changed (overlay, tool, speed,
// toasts, a build, a new selection: uiSignature), else at most
// SLOW_RENDER_MS apart for the moving numbers. Pure, no DOM.
import type { GameApi } from "../game/api";
import { actionSignature } from "../game/game";

/** Clock, meters, balance bar, info numbers: about four times a second. */
export const SLOW_RENDER_MS = 250;

/** Everything whose change should show in the very next frame. Numbers that
 * move continuously (info body, meters) are left out on purpose. */
export function uiSignature(g: GameApi): string {
  const s = g.sim;
  return [
    JSON.stringify(g.overlay),
    g.tool,
    g.speed,
    g.statsOpen,
    g.statsTab,
    g.toasts.map((t) => t.id).join(","),
    g.notice?.id ?? "",
    g.info.title,
    g.info.mix === null ? -1 : g.info.mix.parts.length,
    g.settings.sound,
    g.settings.details,
    g.feedback.kind,
    g.ownsSave,
    s === null ? "-" : `${s.state}|${s.mode}|${actionSignature(s)}|${s.achieved.length}`,
  ].join("\u0001");
}

export class RenderScheduler {
  private lastSig = "";
  private lastVersion = -1;
  private lastAt = -Infinity;

  /** True when the UI should render in this frame (`now` in ms). */
  due(g: GameApi, now: number): boolean {
    if (g.version === this.lastVersion) return false;
    const sig = uiSignature(g);
    if (sig !== this.lastSig || now - this.lastAt >= SLOW_RENDER_MS) {
      this.lastSig = sig;
      this.lastVersion = g.version;
      this.lastAt = now;
      return true;
    }
    return false;
  }

  /** A render happened for another reason (resize, local UI state). */
  mark(g: GameApi, now: number): void {
    this.lastSig = uiSignature(g);
    this.lastVersion = g.version;
    this.lastAt = now;
  }
}
