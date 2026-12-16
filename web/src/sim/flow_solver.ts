// Port of scripts/sim/flow_solver.gd.
// Distributes power through the grid with a multi-source max-flow
// (shortest augmenting paths). Lines are undirected with a capacity.
// Several passes share the same line flows, so a later pass only gets the
// capacity an earlier pass left: that is the merit order.
// Every pass also books on each consumer how much it got from this source
// (node.delivered_by), so the info card can show the power mix per place.
//
// GDScript Dictionaries iterate in insertion order; Map does the same, so
// every loop here visits nodes, lines and supplies in the Godot order.
import { maxf, minf } from "./gdmath";
import type { PowerLine } from "./power_line";
import type { PowerNode } from "./power_node";

export const EPS = 0.0005;
export const MAX_AUGMENTS = 2000;

/** Clears the per-source bookkeeping. Call once per solve, before the passes. */
export function resetDelivered(nodes: Map<number, PowerNode>): void {
  for (const n of nodes.values()) n.deliveredBy = [0.0, 0.0, 0.0];
}

/** Books power that reached a consumer. Only consumers, so for every node
 * the sum of delivered_by equals delivered (batteries charging are not
 * "delivered" and stay at zero). */
function _credit(nodes: Map<number, PowerNode>, id: number, source: number, amount: number): void {
  const n = nodes.get(id);
  if (n !== undefined && n.isConsumer()) n.deliveredBy[source] += amount;
}

/** Per source GW on a line, in the direction of its net flow; sums to |flow|.
 * A later pass may push back against an earlier one (a residual path), so a
 * source can run against the net direction. That part only swaps which
 * source arrives, so it is netted out of the others, proportionally. */
export function lineMix(line: PowerLine): number[] {
  const net = Math.abs(line.flow);
  const dir = line.flow >= 0.0 ? 1.0 : -1.0;
  const mix = [0.0, 0.0, 0.0];
  let forward = 0.0;
  for (let i = 0; i < 3; i++) {
    mix[i] = maxf(0.0, line.flowBySource[i] * dir);
    forward += mix[i];
  }
  if (forward > net && forward > 0.0) {
    for (let i = 0; i < 3; i++) mix[i] *= net / forward;
  }
  return mix;
}

/** nodes: id -> node, lines: id -> line.
 * supply / demand: node id -> GW (both are reduced in place).
 * Returns the total GW moved in this pass. */
export function push(
  nodes: Map<number, PowerNode>,
  lines: Map<number, PowerLine>,
  supply: Map<number, number>,
  demand: Map<number, number>,
  source: number,
): number {
  const adjacency = new Map<number, PowerLine[]>();
  for (const id of nodes.keys()) adjacency.set(id, []);
  for (const line of lines.values()) {
    if (adjacency.has(line.a) && adjacency.has(line.b)) {
      adjacency.get(line.a)!.push(line);
      adjacency.get(line.b)!.push(line);
    }
  }

  let moved = 0.0;
  for (let _i = 0; _i < MAX_AUGMENTS; _i++) {
    // A source that is also a sink serves itself first (no line needed).
    for (const id of [...supply.keys()]) {
      if ((demand.get(id) ?? 0.0) > EPS && supply.get(id)! > EPS) {
        const local = minf(supply.get(id)!, demand.get(id)!);
        supply.set(id, supply.get(id)! - local);
        demand.set(id, demand.get(id)! - local);
        moved += local;
        _credit(nodes, id, source, local);
      }
    }

    const parent = new Map<number, [number, PowerLine] | null>(); // node id -> [prev id, line]
    const queue: number[] = [];
    for (const [id, s] of supply) {
      if (s > EPS) {
        parent.set(id, null);
        queue.push(id);
      }
    }
    let found = -1;
    let head = 0;
    while (head < queue.length && found === -1) {
      const u = queue[head];
      head += 1;
      // adjacency[u]: GDScript errors on a missing key; supplies are always nodes.
      for (const line of adjacency.get(u)!) {
        const v = line.other(u);
        if (parent.has(v) || line.residualFrom(u) <= EPS) continue;
        parent.set(v, [u, line]);
        if ((demand.get(v) ?? 0.0) > EPS) {
          found = v;
          break;
        }
        queue.push(v);
      }
    }
    if (found === -1) break;

    // Walk back to find the bottleneck and the source of this path.
    let amount = demand.get(found)!;
    let v = found;
    while (parent.get(v) != null) {
      const step = parent.get(v)!;
      amount = minf(amount, step[1].residualFrom(step[0]));
      v = step[0];
    }
    const start = v;
    amount = minf(amount, supply.get(start)!);

    v = found;
    while (parent.get(v) != null) {
      const step = parent.get(v)!;
      step[1].pushFrom(step[0], amount, source);
      v = step[0];
    }
    supply.set(start, supply.get(start)! - amount);
    demand.set(found, demand.get(found)! - amount);
    moved += amount;
    _credit(nodes, found, source, amount);
  }
  return moved;
}

export const FlowSolver = { EPS, MAX_AUGMENTS, resetDelivered, lineMix, push };
