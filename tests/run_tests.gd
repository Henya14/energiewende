## Headless tests for the simulation.
## Run: godot --headless --path . --script res://tests/run_tests.gd
extends SceneTree

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const PowerNode := preload("res://scripts/sim/power_node.gd")
const WorldView := preload("res://scripts/world_view.gd")
const K := Config.Kind
const SMALL := Config.LineSize.SMALL
const BIG := Config.LineSize.BIG

var failures := 0
var checks := 0

func _init() -> void:
	for t in [
		"test_capacity_limits_delivery",
		"test_merit_order_green_before_coal",
		"test_battery_charges_at_noon_and_discharges_at_night",
		"test_unconnected_wind_is_curtailed",
		"test_tokens_mode_uses_and_refunds_tokens",
		"test_tokens_mode_refuses_without_token_and_changes_nothing",
		"test_money_mode_pays_and_refuses_without_money",
		"test_money_mode_uses_free_items_first",
		"test_mountain_blocks_line_and_building",
		"test_site_factor_offshore_better_than_south",
		"test_parallel_line_limit",
		"test_long_lines_lose_capacity_big_lines_lose_less",
		"test_day_end_offers_upgrades_and_applies_choice",
		"test_unserved_consumer_causes_blackout",
		"test_co2_budget_exceeded_loses",
		"test_coal_shutdown_gives_reward_and_stops_co2",
		"test_buerger_pv_lowers_daytime_demand",
		"test_start_network_serves_start_areas",
		"test_week_with_spawns_runs_and_ends",
		"test_spawns_start_every_12_hours_and_speed_up",
		"test_new_area_is_announced_before_it_appears",
		"test_coal_reserve_is_unused_coal_capacity",
		"test_places_keep_a_minimum_distance",
		"test_labels_never_overlap_in_the_dense_numbers_view",
	]:
		call(t)
	print("\n%d checks, %d failures" % [checks, failures])
	quit(1 if failures > 0 else 0)

func check(cond: bool, msg: String) -> void:
	checks += 1
	if not cond:
		failures += 1
		print("  FAIL: ", msg)

func near(a: float, b: float, msg: String, eps := 0.02) -> void:
	check(absf(a - b) <= eps, "%s (got %.3f, want %.3f)" % [msg, a, b])

## Empty sim without the map places, at hour h of day 1, growth = 1.
func empty_sim(mode := Config.Mode.TOKENS, h := 7.0) -> Sim:
	var s := Sim.new()
	s.mode = mode
	s.inventory = { "line_small": 5, "line_big": 5, "wind": 5, "solar": 5, "battery": 5, "hub": 5, "buerger_pv": 0 }
	s.hour_total = h
	s.noise.seed = 3
	return s

func add(s: Sim, kind: int, x: float, demand := 0.0, factor := 1.0):
	var n = s._new_node(kind, Vector2(x, 400), "n%d" % s._next_id)
	n.base_demand = demand
	n.site_factor = factor
	return n

# -----------------------------------------------------------------------------

func test_capacity_limits_delivery() -> void:
	print("capacity limits delivery")
	var s := empty_sim()
	var c = add(s, K.COAL, 400)
	var ind = add(s, K.INDUSTRY, 410, 5.0)
	var r := s.build_line(c.id, ind.id, SMALL)
	check(r.ok, "line built")
	s.solve(0.0)
	var cap: float = s.lines[r.line_id].capacity
	near(ind.delivered, cap, "delivery equals line capacity")
	check(ind.delivered < 5.0, "industry not fully served")

func test_merit_order_green_before_coal() -> void:
	print("merit order")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var c = add(s, K.COAL, 420)
	var ind = add(s, K.INDUSTRY, 400, 6.0)
	s.build_line(sol.id, ind.id, BIG)
	s.build_line(c.id, ind.id, BIG)
	s.solve(0.0)
	near(sol.produced, Config.RATED[K.SOLAR], "solar runs at full output")
	near(c.produced, 6.0 * s.growth() - Config.RATED[K.SOLAR], "coal only fills the gap")
	near(ind.delivered, ind.demand, "industry fully served")

func test_battery_charges_at_noon_and_discharges_at_night() -> void:
	print("battery")
	var s := empty_sim(Config.Mode.TOKENS, 11.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var bat = add(s, K.BATTERY, 400)
	var home = add(s, K.HOUSING, 420, 1.0)
	s.build_line(sol.id, bat.id, BIG)
	s.build_line(bat.id, home.id, BIG)
	s.advance(2.0)
	check(bat.stored > 1.0, "battery charged at noon (stored %.2f)" % bat.stored)
	check(sol.curtailed < sol.available, "not everything curtailed")
	s.hour_total = 22.0
	var before: float = bat.stored
	s.advance(1.0)
	check(bat.stored < before, "battery discharges at night")
	check(home.served_ratio() > 0.99, "housing served from storage at night")
	near(s.now_coal, 0.0, "no coal used")

func test_unconnected_wind_is_curtailed() -> void:
	print("curtailment")
	var s := empty_sim()
	var w = add(s, K.WIND, 300, 0.0, 1.0)
	s.solve(0.0)
	check(w.available > 0.0, "wind blows")
	near(w.curtailed, w.available, "all wind curtailed without lines")
	near(s.now_curtailed, w.available, "total curtailed")

func test_tokens_mode_uses_and_refunds_tokens() -> void:
	print("tokens: use and refund")
	var s := empty_sim()
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	var r := s.build_line(a.id, b.id, SMALL)
	check(r.ok and r.uses_token, "built with a token")
	check(s.inventory.line_small == 4, "one small token used")
	s.remove_line(r.line_id)
	check(s.inventory.line_small == 5, "token refunded")
	check(s.lines.is_empty(), "line removed")

func test_tokens_mode_refuses_without_token_and_changes_nothing() -> void:
	print("tokens: refuse")
	var s := empty_sim()
	s.inventory.line_big = 0
	s.inventory.wind = 0
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	var r := s.build_line(a.id, b.id, BIG)
	check(not r.ok, "refused")
	check(s.lines.is_empty(), "no line stored")
	check(s.inventory.line_big == 0, "inventory unchanged")
	var p := s.place(K.WIND, Geo.project(9.5, 53.0))
	check(not p.ok, "wind refused without token")
	check(s.nodes.size() == 2, "no node stored")

func test_money_mode_pays_and_refuses_without_money() -> void:
	print("money: pay and refuse")
	var s := empty_sim(Config.Mode.MONEY)
	for key in s.inventory:
		s.inventory[key] = 0
	s.money = 100.0
	var pos := Geo.project(9.5, 53.0)
	var p := s.place(K.WIND, pos)
	check(p.ok and not p.uses_token, "wind bought with money")
	near(s.money, 100.0 - Config.PRICE.wind, "price paid")
	s.money = 5.0
	var p2 := s.place(K.WIND, pos + Vector2(60, 0))
	check(not p2.ok, "refused when too poor")
	near(s.money, 5.0, "money unchanged after refusal")
	check(s.nodes.size() == 1, "no extra node")
	s.remove_node(p.node_id)
	near(s.money, 5.0 + Config.PRICE.wind * Config.REFUND_SHARE, "half refunded")

func test_money_mode_uses_free_items_first() -> void:
	print("money: free items first")
	var s := empty_sim(Config.Mode.MONEY)
	s.money = 50.0
	s.inventory.solar = 1
	var p := s.place(K.SOLAR, Geo.project(11.5, 48.6))
	check(p.ok and p.uses_token, "free solar used")
	near(s.money, 50.0, "money untouched")
	check(s.inventory.solar == 0, "free item consumed")

func test_mountain_blocks_line_and_building() -> void:
	print("mountains")
	var west := Geo.project(9.9, 51.75)
	var east := Geo.project(11.4, 51.75)
	var r := Geo.route(west, east)
	check(r.blocked_by == "Harz", "Harz blocks a straight west-east line (got '%s')" % r.blocked_by)
	var s := empty_sim()
	var p := s.place(K.HUB, Geo.project(10.65, 51.75))
	check(not p.ok, "no building inside the Harz")
	var a = s._new_node(K.HUB, west)
	var b = s._new_node(K.HUB, east)
	var lp := s.line_preview(a.id, b.id, SMALL)
	check(not lp.ok and lp.reason.contains("Harz"), "line preview names the mountain")

func test_site_factor_offshore_better_than_south() -> void:
	print("site factors")
	var offshore := Geo.site_factor(K.WIND, Geo.project(7.0, 54.35))
	var south := Geo.site_factor(K.WIND, Geo.project(11.0, 48.0))
	check(offshore > 1.5, "offshore wind is strong (%.2f)" % offshore)
	check(south < 0.6, "southern wind is weak (%.2f)" % south)
	var sol_south := Geo.site_factor(K.SOLAR, Geo.project(11.7, 48.55))
	var sol_north := Geo.site_factor(K.SOLAR, Geo.project(9.5, 54.3))
	check(sol_south > sol_north + 0.4, "solar better in the south")
	var s := empty_sim()
	check(s.place_preview(K.WIND, Geo.project(7.0, 54.35)).ok, "wind allowed offshore")
	check(not s.place_preview(K.SOLAR, Geo.project(7.0, 54.35)).ok, "solar not allowed at sea")

func test_parallel_line_limit() -> void:
	print("parallel limit")
	var s := empty_sim()
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	for i in Config.MAX_PARALLEL:
		check(s.build_line(a.id, b.id, SMALL).ok, "parallel line %d" % i)
	check(not s.build_line(a.id, b.id, SMALL).ok, "one too many refused")
	check(s.lines.size() == Config.MAX_PARALLEL, "line count")

func test_long_lines_lose_capacity_big_lines_lose_less() -> void:
	print("line losses")
	var s := empty_sim()
	var short_eff := s.line_efficiency(SMALL, 20.0)
	var long_small := s.line_efficiency(SMALL, 400.0)
	var long_big := s.line_efficiency(BIG, 400.0)
	check(short_eff > 0.95, "short line almost lossless")
	check(long_small < 0.7, "long small line loses a lot (%.2f)" % long_small)
	check(long_big > long_small + 0.15, "HGUE loses less (%.2f)" % long_big)

func test_day_end_offers_upgrades_and_applies_choice() -> void:
	print("day end upgrades")
	var s := empty_sim(Config.Mode.TOKENS, 23.5)
	s.advance(1.0)
	check(s.state == "upgrade", "upgrade screen after midnight (state %s)" % s.state)
	check(s.upgrade_choices.size() == 3, "three choices")
	for u in s.upgrade_choices:
		check(not u.get("money_only", false), "no money cards in token mode")
	var chosen: Dictionary = s.upgrade_choices[0]
	var before := s.inventory.duplicate()
	s.choose_upgrade(0)
	check(s.state == "running", "running again")
	for key in chosen.get("give", {}):
		check(s.inventory[key] == before[key] + chosen.give[key], "gave " + key)
	var hour_before := s.hour_total
	s.advance(0.5)
	check(s.hour_total > hour_before, "time moves on after choosing")

func test_unserved_consumer_causes_blackout() -> void:
	print("blackout")
	var s := empty_sim()
	var ind = add(s, K.INDUSTRY, 400, 2.0)
	s.advance(Config.FAIL_HOURS * 0.5)
	check(s.state == "running", "still running at half time")
	check(ind.pressure > 0.4 and ind.pressure < 0.6, "pressure half full (%.2f)" % ind.pressure)
	s.advance(Config.FAIL_HOURS * 0.6)
	check(s.state == "lost", "lost after FAIL_HOURS")
	check(s.end_reason.contains(ind.name), "reason names the area")

func test_co2_budget_exceeded_loses() -> void:
	print("co2 budget")
	var s := empty_sim()
	var c = add(s, K.COAL, 400)
	var ind = add(s, K.INDUSTRY, 410, 2.0)
	s.build_line(c.id, ind.id, BIG)
	s.co2_used = Config.CO2_BUDGET_GWH - 1.0
	s.advance(1.0)
	check(s.state == "lost", "lost when budget is used up")
	check(s.end_reason.contains("CO₂"), "reason mentions CO2")

func test_coal_shutdown_gives_reward_and_stops_co2() -> void:
	print("coal shutdown")
	var s := empty_sim(Config.Mode.MONEY)
	s.money = 0.0
	var c = add(s, K.COAL, 400)
	var ind = add(s, K.INDUSTRY, 410, 2.0)
	s.inventory.line_small = 1
	s.build_line(c.id, ind.id, SMALL)
	var small_before: int = s.inventory.line_small
	check(s.shutdown_coal(c.id), "shut down")
	check(not s.nodes.has(c.id), "plant removed")
	check(s.lines.is_empty(), "its lines removed")
	check(s.inventory.line_small == small_before + 1 + Config.COAL_SHUTDOWN_REWARD.line_small, "line refunded and reward")
	near(s.money, Config.COAL_SHUTDOWN_MONEY, "money mode grant")
	near(s.now_coal, 0.0, "no coal power any more")

func test_buerger_pv_lowers_daytime_demand() -> void:
	print("buerger pv")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var home = add(s, K.HOUSING, 400, 2.0)
	s.solve(0.0)
	var before: float = home.demand
	check(not s.apply_buerger_pv(home.id).ok, "refused without inventory")
	s.inventory.buerger_pv = 1
	check(s.apply_buerger_pv(home.id).ok, "applied")
	check(home.demand < before, "demand lower at noon")
	s.hour_total = 22.0
	s.solve(0.0)
	near(home.demand, 2.0 * s.growth() * Sim.housing_curve(22.0), "no effect at night")

func test_start_network_serves_start_areas() -> void:
	print("start network")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 7)
	check(s.lines.size() == 2, "two prebuilt lines")
	s.advance(3.0)
	for n in s.nodes.values():
		if n.is_consumer():
			check(n.served_ratio() > 0.99, "%s served at start (%.2f)" % [n.name, n.served_ratio()])

func test_week_with_spawns_runs_and_ends() -> void:
	print("week run (idle player)")
	var s := Sim.new()
	s.start(Config.Mode.MONEY, 11)
	var guard := 0
	while (s.state == "running" or s.state == "upgrade") and guard < 20000:
		if s.state == "upgrade":
			s.choose_upgrade(0)
		s.advance(0.5)
		guard += 1
	check(s.state == "lost", "idle player loses (state %s)" % s.state)
	check(s.day() >= 1, "time progressed")
	print("  idle player: ", s.end_reason, " on day ", s.day())

func test_spawns_start_every_12_hours_and_speed_up() -> void:
	print("spawn pace")
	near(Sim.spawn_interval(0.0), 12.0, "12 h at the start")
	near(Sim.spawn_interval(1.0), 5.0, "5 h at the end")
	check(Sim.spawn_interval(0.5) < Sim.spawn_interval(0.2), "gets faster over the week")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 3)
	var start_nodes := s.nodes.size()
	s.advance(11.5)
	check(s.nodes.size() == start_nodes, "nothing new before 12 h")
	s.advance(1.0)
	check(s.nodes.size() == start_nodes + 1, "first new area after 12 h")

func test_new_area_is_announced_before_it_appears() -> void:
	print("spawn warning")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 4)
	check(s.upcoming().is_empty(), "no warning right at the start")
	var next_name: String = s.spawn_pool[0].name
	s.advance(Config.SPAWN_INTERVAL_START - Config.SPAWN_WARNING_HOURS + 0.5)
	var soon := s.upcoming()
	check(not soon.is_empty() and soon.name == next_name, "warning names the next area")
	check(soon.get("hours", 0.0) <= Config.SPAWN_WARNING_HOURS, "hours left within the warning time")
	var announced := false
	for e in s.events:
		if e.text.contains(next_name):
			announced = true
	check(announced, "a toast announces it once")
	s.events.clear()
	s.advance(Config.SPAWN_WARNING_HOURS)
	var appeared := false
	for n in s.nodes.values():
		if n.name == next_name:
			appeared = true
	check(appeared, "the announced area appears")
	var again := 0
	for e in s.events:
		if e.text.begins_with("Bald: " + next_name):
			again += 1
	check(again == 0, "not announced twice")

func test_coal_reserve_is_unused_coal_capacity() -> void:
	print("coal reserve")
	var s := empty_sim()
	var c = add(s, K.COAL, 400)
	var ind = add(s, K.INDUSTRY, 410, 2.0)
	s.build_line(c.id, ind.id, BIG)
	s.solve(0.0)
	near(s.now_coal_reserve, Config.RATED[K.COAL] - 2.0, "reserve = capacity minus output")
	near(c.produced, 2.0, "plant output")

func test_places_keep_a_minimum_distance() -> void:
	print("places spread out: supply rings of neighbours never overlap")
	# The light disc behind each supply ring hides lines under it, so two
	# neighbours whose discs touch would hide the line between them.
	var view = WorldView.new()
	var pts := []
	for place in Geo.PLACES:
		var n := PowerNode.new()
		n.kind = place.kind
		n.base_demand = place.get("demand", 0.0)
		pts.append([place.name, Geo.project(place.lon, place.lat), view.halo_radius(n)])
	for i in pts.size():
		for j in range(i + 1, pts.size()):
			var d: float = pts[i][1].distance_to(pts[j][1])
			var need: float = pts[i][2] + pts[j][2] + 4.0
			check(d >= need, "%s and %s are %.0f px apart, rings need %.0f" % [pts[i][0], pts[j][0], d, need])
	view.free()


func test_labels_never_overlap_in_the_dense_numbers_view() -> void:
	print("labels never overlap each other or a piece, even with all numbers on")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 5)
	s.advance(70.0) # many areas on the map
	var view = WorldView.new()
	view._ready()
	view.sim = s
	view.show_all_numbers = true
	view.show_zone_kind = K.WIND
	view.compute_paths()
	var layout: Array = view._make_layout()
	check(layout.size() >= s.nodes.size() / 2, "most labels placed (%d)" % layout.size())
	for i in layout.size():
		var a: Rect2 = layout[i].rect
		check(Config.BOARD.encloses(a), "%s stays on the board" % layout[i].key)
		check(not a.intersects(Config.BALANCE), "%s keeps off the balance bar" % layout[i].key)
		for j in range(i + 1, layout.size()):
			check(not a.intersects(layout[j].rect), "%s and %s do not overlap" % [layout[i].key, layout[j].key])
		for n in s.nodes.values():
			var q := Vector2(clampf(n.pos.x, a.position.x, a.end.x), clampf(n.pos.y, a.position.y, a.end.y))
			check(q.distance_to(n.pos) >= view.node_extent(n), "%s does not cover %s" % [layout[i].key, n.name])
	view.free()
