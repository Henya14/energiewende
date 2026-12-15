## Distributes power through the grid with a multi-source max-flow
## (shortest augmenting paths). Lines are undirected with a capacity.
## Several passes share the same line flows, so a later pass only gets the
## capacity an earlier pass left: that is the merit order.
extends RefCounted

const EPS := 0.0005
const MAX_AUGMENTS := 2000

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
	return moved
