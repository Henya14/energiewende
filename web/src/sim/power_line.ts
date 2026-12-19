// Port of scripts/sim/power_line.gd.
// A transmission line between two nodes. Undirected; flow > 0 means a -> b.
import { Vec2 } from "./vec2";

export const Source = { GREEN: 0, STORAGE: 1, COAL: 2 } as const;
export type Source = (typeof Source)[keyof typeof Source];

export class PowerLine {
  static readonly Source = Source;

  id = 0;
  a = 0;
  b = 0;
  size = 0;
  baseCapacity = 0.0;
  capacity = 0.0;
  lengthPx = 0.0;
  path: Vec2[] = [];
  prebuilt = false;
  /** Free link between two close parks; goes away with its park. */
  auto = false;
  /** Gives a line token back when demolished. False for
   * the second half of a line split by an Umspannwerk: the line was one token. */
  refundToken = true;
  /** The line this one was split from, 0 when it was never split. New rules:
   * the token comes back with the last piece of it (Sim._giveBack). */
  piece = 0;
  /** ct it added to the Strompreis; split lines share it by length. */
  paidCt = 0.0;

  flow = 0.0;
  /** Signed flow per source, used to color the animated dots. */
  flowBySource: number[] = [0.0, 0.0, 0.0];

  resetFlow(): void {
    this.flow = 0.0;
    this.flowBySource = [0.0, 0.0, 0.0];
  }

  residualFrom(nodeId: number): number {
    if (nodeId === this.a) return this.capacity - this.flow;
    return this.capacity + this.flow;
  }

  pushFrom(nodeId: number, amount: number, source: number): void {
    const signed = nodeId === this.a ? amount : -amount;
    this.flow += signed;
    this.flowBySource[source] += signed;
  }

  other(nodeId: number): number {
    return nodeId === this.a ? this.b : this.a;
  }

  loadRatio(): number {
    if (this.capacity <= 0.0) return 0.0;
    return Math.abs(this.flow) / this.capacity;
  }
}
