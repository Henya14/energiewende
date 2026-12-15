## A transmission line between two nodes. Undirected; flow > 0 means a -> b.
extends RefCounted

enum Source { GREEN, STORAGE, COAL }

var id: int
var a: int
var b: int
var size: int
var base_capacity := 0.0
var capacity := 0.0
var length_px := 0.0
var path := PackedVector2Array()
var prebuilt := false
## Free link between two close parks; goes away with its park.
var auto := false
## What the player paid in money mode (for the refund).
var paid := 0.0
## Gives a line token back when demolished (if nothing was paid). False for
## the second half of a line split by an Umspannwerk: the line was one token.
var refund_token := true

var flow := 0.0
## Signed flow per source, used to color the animated dots.
var flow_by_source := [0.0, 0.0, 0.0]

func reset_flow() -> void:
	flow = 0.0
	flow_by_source = [0.0, 0.0, 0.0]

func residual_from(node_id: int) -> float:
	if node_id == a:
		return capacity - flow
	return capacity + flow

func push_from(node_id: int, amount: float, source: int) -> void:
	var signed := amount if node_id == a else -amount
	flow += signed
	flow_by_source[source] += signed

func other(node_id: int) -> int:
	return b if node_id == a else a

func load_ratio() -> float:
	if capacity <= 0.0:
		return 0.0
	return absf(flow) / capacity
