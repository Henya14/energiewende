// Port of scripts/ui/selection.gd.
// What the player has picked: a build tool, or in select mode a node or line.
// Decides what the info card shows. Pure state, no UI, so it can be tested.
//
// Rules (from play-testing):
// - "select" is a real mode: nothing gets built, a click picks a node or line.
// - Picking a tool clears the picked node or line, so the card shows the tool.
// - Picking the active tool again, or Esc, goes back to select mode.
// - Clicking empty map in select mode clears the pick.
// - The card shows the last explicit choice; hovering never changes it.
import type { Tool } from "./api";

export const SELECT: Tool = "select";

export type InfoSource = ["node", number] | ["line", number] | ["tool", Tool];

export class Selection {
  tool: Tool = SELECT;
  node = -1;
  line = -1;

  /** Returns the tool that is active afterwards. */
  chooseTool(t: Tool): Tool {
    if (t === this.tool && t !== SELECT) t = SELECT;
    this.tool = t;
    this.node = -1;
    this.line = -1;
    return this.tool;
  }

  /** A left click on the map in select mode. Build tools ignore it here. */
  click(nodeId: number, lineId: number): void {
    if (this.tool !== SELECT) return;
    this.node = nodeId;
    this.line = nodeId === -1 ? lineId : -1;
  }

  /** Esc: back to select mode, nothing picked. */
  escape(): void {
    this.tool = SELECT;
    this.node = -1;
    this.line = -1;
  }

  /** Drops a pick that no longer exists (demolished, shut down). */
  forgetMissing(nodeExists: boolean, lineExists: boolean): void {
    if (this.node !== -1 && !nodeExists) this.node = -1;
    if (this.line !== -1 && !lineExists) this.line = -1;
  }

  infoSource(): InfoSource {
    if (this.node !== -1) return ["node", this.node];
    if (this.line !== -1) return ["line", this.line];
    return ["tool", this.tool];
  }
}
