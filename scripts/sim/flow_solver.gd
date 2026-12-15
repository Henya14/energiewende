## Distributes power through the grid with a multi-source max-flow
## (shortest augmenting paths). Lines are undirected with a capacity.
## Several passes share the same line flows, so a later pass only gets the
## capacity an earlier pass left: that is the merit order.
## Every pass also books on each consumer how much it got from this source
## (node.delivered_by), so the info card can show the power mix per place.
extends RefCounted

const EPS := 0.0005
const MAX_AUGMENTS := 2000

## Clears the per-source bookkeeping. Call once per solve, before the passes.
static func reset_delivered(nodes: Dictionary) -> void:
	for n in nodes.values():
		n.delivered_by = [0.0, 0.0, 0.0]

## Books power that reached a consumer. Only consumers, so for every node
## the sum of delivered_by equals delivered (batteries charging are not
## "delivered" and stay at zero).
static func _credit(nodes: Dictionary, id: int, source: int, amount: float) -> void:
	var n = nodes.get(id)
	if n != null and n.is_consumer():
		n.delivered_by[source] += amount

## Per source GW on a line, in the direction of its net flow; sums to |flow|.
## A later pass may push back against an earlier one (a residual path), so a
## source can run against the net direction. That part only swaps which
## source arrives, so it is netted out of the others, proportionally.
static func line_mix(line) -> Array:
	var net := absf(line.flow)
	var dir := 1.0 if line.flow >= 0.0 else -1.0
	var mix := [0.0, 0.0, 0.0]
	var forward := 0.0
	for i in 3:
		mix[i] = maxf(0.0, line.flow_by_source[i] * dir)
		forward += mix[i]
	if forward > net and forward > 0.0:
		for i in 3:
			mix[i] *= net / forward
	return mix

## nodes: Dictionary id -> node, lines: Dictionary id -> line.
## supply / demand: Dictionary node id -> GW (both are reduced in place).
## Returns the total GW moved in this pass.
static func push(nodes: Dictionary, lines: Dictionary, supply: Dictionary, demand: Dictionary, source: int) -> float:
	var adjacency := {}
	for id in nodes:
		adjacency[id] = []
	for line in lines.values():
		if adjacency.has(line.a) and adjacency.has(line.b):
			adjacency[line.a].append(line)
			adjacency[line.b].append(line)

	var moved := 0.0
	for _i in MAX_AUGMENTS:
		# A source that is also a sink serves itself first (no line needed).
		for id in supply.keys():
			if demand.get(id, 0.0) > EPS and supply[id] > EPS:
				var local := minf(supply[id], demand[id])
				supply[id] -= local
				demand[id] -= local
				moved += local
				_credit(nodes, id, source, local)

		var parent := {} # node id -> [prev id, line]
		var queue: Array = []
		for id in supply:
			if supply[id] > EPS:
				parent[id] = null
				queue.append(id)
		var found := -1
		var head := 0
		while head < queue.size() and found == -1:
			var u: int = queue[head]
			head += 1
			for line in adjacency[u]:
				var v: int = line.other(u)
				if parent.has(v) or line.residual_from(u) <= EPS:
					continue
				parent[v] = [u, line]
				if demand.get(v, 0.0) > EPS:
					found = v
					break
				queue.append(v)
		if found == -1:
			break

		# Walk back to find the bottleneck and the source of this path.
		var amount: float = demand[found]
		var v := found
		while parent[v] != null:
			var step: Array = parent[v]
			amount = minf(amount, step[1].residual_from(step[0]))
			v = step[0]
		var start := v
		amount = minf(amount, supply[start])

		v = found
		while parent[v] != null:
			var step: Array = parent[v]
			step[1].push_from(step[0], amount, source)
			v = step[0]
		supply[start] -= amount
		demand[found] -= amount
		moved += amount
		_credit(nodes, found, source, amount)
	return moved
