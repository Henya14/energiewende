## What the player has picked: a build tool, or in select mode a node or line.
## Decides what the info card shows. Pure state, no UI, so it can be tested.
##
## Rules (from play-testing):
## - "select" is a real mode: nothing gets built, a click picks a node or line.
## - Picking a tool clears the picked node or line, so the card shows the tool.
## - Picking the active tool again, or Esc, goes back to select mode.
## - Clicking empty map in select mode clears the pick.
## - The card shows the last explicit choice; hovering never changes it.
extends RefCounted

const SELECT := "select"

var tool := SELECT
var node := -1
var line := -1

## Returns the tool that is active afterwards.
func choose_tool(t: String) -> String:
	if t == tool and t != SELECT:
		t = SELECT
	tool = t
	node = -1
	line = -1
	return tool

## A left click on the map in select mode. Build tools ignore it here.
func click(node_id: int, line_id: int) -> void:
	if tool != SELECT:
		return
	node = node_id
	line = line_id if node_id == -1 else -1

## Esc: back to select mode, nothing picked.
func escape() -> void:
	tool = SELECT
	node = -1
	line = -1

## Drops a pick that no longer exists (demolished, shut down).
func forget_missing(node_exists: bool, line_exists: bool) -> void:
	if node != -1 and not node_exists:
		node = -1
	if line != -1 and not line_exists:
		line = -1

## ["node", id] | ["line", id] | ["tool", name]
func info_source() -> Array:
	if node != -1:
		return ["node", node]
	if line != -1:
		return ["line", line]
	return ["tool", tool]
