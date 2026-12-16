## Headless tests for the simulation.
## Run: godot --headless --path . --script res://tests/run_tests.gd
extends SceneTree

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const PowerNode := preload("res://scripts/sim/power_node.gd")
const PowerLine := preload("res://scripts/sim/power_line.gd")
const FlowSolver := preload("res://scripts/sim/flow_solver.gd")
const G := PowerLine.Source.GREEN
const ST := PowerLine.Source.STORAGE
const CO := PowerLine.Source.COAL
const WorldView := preload("res://scripts/world_view.gd")
const Selection := preload("res://scripts/ui/selection.gd")
const Background := preload("res://scripts/background.gd")
const Hud := preload("res://scripts/ui/hud.gd")
const SaveGame := preload("res://scripts/save_game.gd")
const Main := preload("res://scripts/main.gd")
const K := Config.Kind
const SMALL := Config.LineSize.SMALL
const BIG := Config.LineSize.BIG

var failures := 0
var checks := 0

func _initialize() -> void:
	await process_frame # root is in the tree from here on (scene tests need _ready)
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
		"test_select_mode_picks_and_clears",
		"test_choosing_a_tool_shows_the_tool_not_the_old_pick",
		"test_same_tool_again_or_escape_goes_back_to_select",
		"test_a_zone_holds_at_most_four_parks",
		"test_close_parks_connect_by_themselves",
		"test_built_coal_plant_is_smaller_and_has_no_shutdown_reward",
		"test_undo_build_line_gives_the_token_back",
		"test_undo_place_removes_park_and_its_auto_links_full_refund",
		"test_undo_demolish_restores_park_and_lines",
		"test_refused_undo_changes_nothing",
		"test_undo_is_newest_first_and_twice_undoes_two",
		"test_undo_expires_and_is_cleared_by_shutdown",
		"test_upgrade_small_line_to_big_and_undo",
		"test_upgrade_refused_changes_nothing",
		"test_week_demand_stays_below_buildable_supply",
		"test_lines_sharing_a_stretch_are_drawn_side_by_side",
		"test_storage_joins_a_park_cluster_for_free_and_undo_removes_the_links",
		"test_hub_on_a_line_is_put_into_it_and_undo_restores_the_line",
		"test_battery_on_a_line_splits_it_and_joins_parks",
		"test_refused_placement_on_a_line_changes_nothing",
		"test_split_line_refunds_like_the_whole_line",
		"test_routes_keep_clear_of_other_places",
		"test_route_without_a_free_candidate_keeps_the_old_choice",
		"test_spawns_take_turns_between_north_middle_and_south",
		"test_frankfurt_is_a_constant_demand_area",
		"test_power_mix_per_consumer_green_before_coal",
		"test_power_mix_with_shortage_sums_to_delivered",
		"test_power_mix_is_reset_every_solve",
		"test_power_mix_from_storage_and_battery_charging_not_counted",
		"test_power_mix_sums_in_a_whole_game",
		"test_line_mix_follows_net_flow",
		"test_lines_merging_from_opposite_sides_do_not_cross",
		"test_background_follows_the_game_clock_smoothly",
		"test_long_run_does_not_redo_line_paths_every_frame",
		"test_label_layout_only_checks_nearby_pieces",
		"test_slow_frames_neither_skip_game_time_nor_layout_every_frame",
		"test_eco_corridor_sets_the_number_of_choices",
		"test_day_share_counts_only_today",
		"test_two_solar_parks_unlock_a_bonus_once_and_undo_takes_it_back",
		"test_coal_shutdown_unlocks_kohleausstieg_once",
		"test_achievements_and_eco_result_survive_save_and_load",
		"test_long_words_shrink_instead_of_breaking",
		"test_stats_lists_busiest_lines_and_curtailed_parks",
		"test_new_area_moves_off_a_line",
		"test_solar_zones_are_buildable",
		"test_line_colour_follows_load",
		"test_plants_show_where_their_power_goes",
		"test_green_split_into_wind_and_sun",
		"test_hub_distributes_for_free",
		"test_import_helps_at_night_but_runs_out",
		"test_map_redraws_when_the_grid_changes",
		"test_buerger_pv_can_be_removed_and_undone",
		"test_wind_is_calmer_and_has_a_forecast",
		"test_storage_carries_an_evening",
		"test_flow_beads_move_smoothly_at_2x",
	]:
		call(t)
	preload("res://tests/meta_tests.gd").new().run(self) # save/load, settings, credits, sound
	preload("res://tests/feedback_tests.gd").new().run(self) # feedback window rules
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
	check(s.supply_choices.size() == Config.DAILY_SUPPLY.size(), "all supply picks offered (%d)" % s.supply_choices.size())
	var chosen: Dictionary = s.upgrade_choices[0]
	var sup: Dictionary = s.supply_choices[2]
	var before := s.inventory.duplicate()
	s.choose_upgrade(0, 9)
	check(s.state == "upgrade" and s.inventory == before, "invalid supply pick changes nothing")
	s.choose_upgrade(0, 2)
	check(s.state == "running", "running again")
	var want := {}
	for g in [chosen.get("give", {}), sup.give]:
		for key in g:
			want[key] = want.get(key, 0) + g[key]
	for key in want:
		check(s.inventory[key] == before.get(key, 0) + want[key], "gave " + key)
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
	near(Sim.spawn_interval(0.0), Config.SPAWN_INTERVAL_START, "quick at the start")
	near(Sim.spawn_interval(1.0), Config.SPAWN_INTERVAL_END, "slower at the end")
	check(Sim.spawn_interval(0.5) > Sim.spawn_interval(0.2), "gets slower over the week (play-test 2: load exploded from day 4)")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 3)
	var start_nodes := s.nodes.size()
	var small: int = s.inventory.line_small
	s.advance(Config.SPAWN_INTERVAL_START - 0.5)
	check(s.nodes.size() == start_nodes, "nothing new before the first interval")
	s.advance(1.0)
	check(s.nodes.size() == start_nodes + 1, "first new area after the first interval")
	check(s.inventory.line_small == small + 1, "a new area brings one small line")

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

func test_select_mode_picks_and_clears() -> void:
	print("select mode: click picks a node or line, empty map clears")
	var sel := Selection.new()
	check(sel.tool == "select", "starts in select mode")
	check(sel.info_source() == ["tool", "select"], "card explains select mode")
	sel.click(4, -1)
	check(sel.info_source() == ["node", 4], "clicked node on the card")
	sel.click(-1, 7)
	check(sel.info_source() == ["line", 7], "clicked line replaces the node")
	sel.click(-1, -1)
	check(sel.info_source() == ["tool", "select"], "empty map clears the pick")
	sel.click(4, -1)
	sel.forget_missing(false, false)
	check(sel.node == -1, "demolished node is dropped")

func test_choosing_a_tool_shows_the_tool_not_the_old_pick() -> void:
	print("choosing a tool replaces the picked node on the card")
	var sel := Selection.new()
	sel.click(4, -1)
	check(sel.choose_tool("wind") == "wind", "wind active")
	check(sel.info_source() == ["tool", "wind"], "card shows the wind tool, not the old node")
	sel.click(9, -1)
	check(sel.info_source() == ["tool", "wind"], "clicks while building do not pick")

func test_same_tool_again_or_escape_goes_back_to_select() -> void:
	print("the active tool again, or Esc, deselects it")
	var sel := Selection.new()
	sel.choose_tool("line_small")
	check(sel.choose_tool("line_small") == "select", "same tool again: select mode")
	sel.choose_tool("solar")
	sel.escape()
	check(sel.tool == "select" and sel.info_source() == ["tool", "select"], "Esc: select mode, nothing picked")

func _zone(name: String) -> Dictionary:
	for z in Geo.zones():
		if z.name == name:
			return z
	return {}

func test_a_zone_holds_at_most_four_parks() -> void:
	print("zone slots")
	var s := empty_sim()
	var z := _zone("Bayern Süd")
	var c: Vector2 = z.center
	for i in 4:
		var r := s.place(K.SOLAR, c + Vector2(-36 + i * 24, 0))
		check(r.ok, "park %d fits (%s)" % [i + 1, r.reason])
	var full := s.place_preview(K.SOLAR, c + Vector2(0, 30))
	check(not full.ok, "fifth park refused")
	check("4/4" in full.reason, "reason names the slots: " + full.reason)
	near(s.zone_slots(K.SOLAR, c).used, 4, "4 used")
	check(s.place_preview(K.WIND, c + Vector2(0, 30)).ok, "wind is not counted in a solar zone")
	s.remove_node(s.node_at(c + Vector2(-36, 0)))
	check(s.place_preview(K.SOLAR, c + Vector2(0, 30)).ok, "demolishing frees a slot")

func test_close_parks_connect_by_themselves() -> void:
	print("auto connection")
	var s := empty_sim()
	var c: Vector2 = _zone("Bayern Süd").center
	var a: int = s.place(K.SOLAR, c).node_id
	var b: int = s.place(K.SOLAR, c + Vector2(30, 0)).node_id
	var far: int = s.place(K.SOLAR, c + Vector2(-80, 0)).node_id
	var autos := s.lines.values().filter(func(l): return l.auto)
	check(autos.size() == 1, "one automatic link (got %d)" % autos.size())
	check(s.parallel_count(a, b) == 1, "close parks linked")
	check(s.parallel_count(a, far) == 0, "far park not linked")
	near(s.inventory.line_small, 5, "auto link costs no line")
	check(autos[0].capacity >= Config.LINE_CAPACITY[BIG] * 0.95, "auto link is not a bottleneck")
	s.remove_line(autos[0].id)
	check(s.parallel_count(a, b) == 1, "auto link cannot be demolished by itself")
	s.remove_node(b)
	check(s.lines.is_empty(), "auto link goes with its park")
	near(s.inventory.line_small, 5, "no line refunded")

func _state(s: Sim) -> String:
	var ln := s.lines.keys()
	ln.sort()
	var nd := s.nodes.keys()
	nd.sort()
	return "%s|%s|%s|%.3f|%d" % [str(nd), str(ln), str(s.inventory), s.money, s.journal.size()]

func test_built_coal_plant_is_smaller_and_has_no_shutdown_reward() -> void:
	print("built coal plant")
	var s := empty_sim()
	s.inventory["coal"] = 1
	var old = add(s, K.COAL, 200)
	var p := s.place(K.COAL, Geo.project(10.0, 52.0))
	check(p.ok and p.uses_token, "coal built from the token")
	var c = s.nodes[p.node_id]
	check(c.built and not old.built, "marked as built")
	s.solve(0.0)
	near(c.available, Config.NEW_COAL_RATED, "new plant has its own power")
	near(old.available, Config.RATED[K.COAL], "old plant keeps 9 GW")
	var wind_before: int = s.inventory.wind
	check(not s.shutdown_coal(c.id), "no Strukturhilfe for a self-built plant")
	check(s.nodes.has(c.id) and s.inventory.wind == wind_before, "nothing changed by the refused shutdown")
	check(s.can_remove_node(c.id), "can be demolished")
	s.remove_node(c.id)
	check(s.inventory.coal == 1 and s.inventory.wind == wind_before, "token back, no reward")

func test_undo_build_line_gives_the_token_back() -> void:
	print("undo: build line")
	var s := empty_sim()
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	var r := s.build_line(a.id, b.id, SMALL)
	check(s.undo_label() == "Kleine Trasse bauen", "label names the action")
	check(s.undo().ok, "undone")
	check(s.lines.is_empty() and s.inventory.line_small == 5, "line gone, token back")
	check(s.journal.is_empty(), "journal empty")
	check(not s.undo().ok, "a second undo has nothing left")
	check(s.inventory.line_small == 5, "and changes nothing")

func test_undo_place_removes_park_and_its_auto_links_full_refund() -> void:
	print("undo: place park (money mode, full price back)")
	var s := empty_sim(Config.Mode.MONEY)
	for key in s.inventory:
		s.inventory[key] = 0
	s.money = 100.0
	var pos := Geo.project(9.5, 53.0)
	var p1 := s.place(K.WIND, pos)
	var p2 := s.place(K.WIND, pos + Vector2(30, 0))
	check(s.lines.size() == 1, "auto link between the parks")
	near(s.money, 100.0 - 2 * Config.PRICE.wind, "two parks paid")
	check(s.undo().ok, "undone")
	check(not s.nodes.has(p2.node_id) and s.nodes.has(p1.node_id), "only the newest park gone")
	check(s.lines.is_empty(), "its auto link gone")
	near(s.money, 100.0 - Config.PRICE.wind, "full price back, not half")

func test_undo_demolish_restores_park_and_lines() -> void:
	print("undo: demolish park with lines")
	var s := empty_sim()
	var hub = add(s, K.HUB, 300)
	var p := s.place(K.WIND, Geo.project(9.5, 53.0))
	var r := s.build_line(p.node_id, hub.id, BIG)
	var before := _state(s)
	s.remove_node(p.node_id)
	check(not s.nodes.has(p.node_id) and s.lines.is_empty(), "demolished")
	check(s.undo().ok, "undone")
	check(s.nodes.has(p.node_id) and s.lines.has(r.line_id), "park and line back with the same ids")
	check(_state(s).get_slice("|", 0) == before.get_slice("|", 0), "same nodes")
	check(s.inventory.wind == 4 and s.inventory.line_big == 4, "refunded tokens taken back")
	s.remove_line(r.line_id)
	check(s.undo().ok and s.lines.has(r.line_id), "demolished line comes back")

func test_refused_undo_changes_nothing() -> void:
	print("undo: refused when the refund is spent")
	var s := empty_sim(Config.Mode.MONEY)
	for key in s.inventory:
		s.inventory[key] = 0
	s.money = 100.0
	var p := s.place(K.WIND, Geo.project(9.5, 53.0))
	s.remove_node(p.node_id)
	s.money = 1.0 # the refund was spent on something else
	var before := _state(s)
	var r := s.undo()
	check(not r.ok and r.reason.contains("Geld"), "refused with the reason")
	check(_state(s) == before, "state and journal unchanged")
	s.money = 50.0
	check(s.undo().ok and s.nodes.has(p.node_id), "works once the money is there")
	near(s.money, 50.0 - Config.PRICE.wind * Config.REFUND_SHARE, "exactly the refund taken back")
	print("undo: refused when the token is used")
	var t := empty_sim()
	var a = add(t, K.COAL, 400)
	var b = add(t, K.HUB, 450)
	var l := t.build_line(a.id, b.id, SMALL)
	t.remove_line(l.line_id)
	t.inventory.line_small = 0
	var before_t := _state(t)
	check(not t.undo().ok, "refused without the token")
	check(_state(t) == before_t, "nothing changed")

func test_undo_is_newest_first_and_twice_undoes_two() -> void:
	print("undo: newest first")
	var s := empty_sim()
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	var c = add(s, K.HUB, 500)
	var l1 := s.build_line(a.id, b.id, SMALL)
	var l2 := s.build_line(b.id, c.id, BIG)
	s.undo()
	check(s.lines.has(l1.line_id) and not s.lines.has(l2.line_id), "newest gone first")
	s.undo()
	check(s.lines.is_empty() and s.inventory.line_small == 5 and s.inventory.line_big == 5, "both gone, all tokens back")

func test_undo_expires_and_is_cleared_by_shutdown() -> void:
	print("undo: window and shutdown")
	var s := empty_sim()
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	s.build_line(a.id, b.id, SMALL)
	s.hour_total += Config.UNDO_HOURS + 0.1
	check(s.undo_label() == "", "too old to undo")
	check(not s.undo().ok and s.lines.size() == 1, "line stays")
	s.build_line(a.id, b.id, SMALL)
	check(s.undo_label() != "", "fresh action undoable")
	s.shutdown_coal(a.id)
	check(s.undo_label() == "", "shutdown clears the journal")

func test_upgrade_small_line_to_big_and_undo() -> void:
	print("line upgrade: small -> big")
	var s := empty_sim()
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	var r := s.build_line(a.id, b.id, SMALL)
	check(s.inventory.line_small == 4, "small used")
	var u := s.upgrade_line(r.line_id)
	check(u.ok, "upgraded")
	check(s.lines[r.line_id].size == BIG, "same line is big now")
	near(s.lines[r.line_id].base_capacity, Config.LINE_CAPACITY[BIG], "big capacity")
	check(s.inventory.line_small == 5 and s.inventory.line_big == 4, "small back, big used")
	check(not s.upgrade_line(r.line_id).ok, "a big line cannot be upgraded again")
	check(s.undo().ok, "undo upgrade")
	check(s.lines[r.line_id].size == SMALL and s.inventory.line_small == 4 and s.inventory.line_big == 5, "small again, tokens as before")
	print("line upgrade: money mode")
	var m := empty_sim(Config.Mode.MONEY)
	for key in m.inventory:
		m.inventory[key] = 0
	m.money = 100.0
	var c = add(m, K.COAL, 400)
	var d = add(m, K.HUB, 450)
	var rm := m.build_line(c.id, d.id, SMALL)
	var after_build := m.money
	var um := m.upgrade_line(rm.line_id)
	check(um.ok, "bought the upgrade")
	near(m.money, after_build + rm.cost - um.cost, "small price back in full, big price paid")
	check(m.undo().ok, "undo")
	near(m.money, after_build, "money as before the upgrade")

func test_upgrade_refused_changes_nothing() -> void:
	print("line upgrade: refused")
	var s := empty_sim()
	s.inventory.line_big = 0
	var a = add(s, K.COAL, 400)
	var b = add(s, K.HUB, 450)
	var r := s.build_line(a.id, b.id, SMALL)
	var before := _state(s)
	var u := s.upgrade_line(r.line_id)
	check(not u.ok and u.reason != "", "refused without a big line")
	check(_state(s) == before and s.lines[r.line_id].size == SMALL, "nothing changed")

## The balance promise from play-testing: peak demand never outgrows what the
## player can have built by then (start stock + daily picks + area gifts),
## estimated with an average evening output per item.
func test_week_demand_stays_below_buildable_supply() -> void:
	print("balance: demand vs buildable supply")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 5)
	var evening := { "wind": 2.5, "coal": Config.NEW_COAL_RATED, "battery": Config.RATED[K.BATTERY] }
	var supply := Config.RATED[K.COAL] * 2.0 # the two old plants
	for key in evening:
		supply += evening[key] * Config.START_INVENTORY_TOKENS.get(key, 0)
	var peak := 0.0
	var day := 1
	while s.day() <= Config.DAYS_TO_WIN and s.state != "won":
		if s.state == "upgrade":
			s.state = "running"
			supply += 2.5 * 2 # e.g. +1 wind park and an upgrade worth about one park
		for n in s.nodes.values():
			n.pressure = 0.0
		s.co2_used = 0.0
		s._step(0.25)
		peak = maxf(peak, s.now_demand)
		if s.day() != day:
			check(peak <= supply, "day %d: peak %.1f GW <= buildable %.1f GW" % [day, peak, supply])
			peak = 0.0
			day = s.day()

func _y_at_x(path: PackedVector2Array, x: float) -> float:
	for i in path.size() - 1:
		var a := path[i]
		var b := path[i + 1]
		if absf(a.y - b.y) < 0.01 and x >= minf(a.x, b.x) and x <= maxf(a.x, b.x):
			return a.y
	return INF

## Play-testing: two parks fed Hamburg and Hannover over the same corner and
## it was unclear which line was full. Lines on a shared stretch must not lie
## on top of each other.
func test_lines_sharing_a_stretch_are_drawn_side_by_side() -> void:
	print("lines on a shared stretch side by side")
	var s := empty_sim()
	var a = add(s, K.HUB, 100)
	var b = add(s, K.HUB, 300)
	var c = s._new_node(K.HUB, Vector2(400, 500), "c")
	var straight := PackedVector2Array([Vector2(100, 400), Vector2(300, 400)])
	var l1 := s._create_line(a.id, b.id, SMALL, { "path": straight, "length": 200.0 })
	var l2 := s._create_line(a.id, c.id, SMALL, { "path": PackedVector2Array([Vector2(100, 400), Vector2(300, 400), Vector2(400, 500)]), "length": 341.0 })
	var l3 := s._create_line(b.id, a.id, BIG, { "path": PackedVector2Array([Vector2(300, 400), Vector2(100, 400)]), "length": 200.0 })
	var view = WorldView.new()
	view.sim = s
	view.compute_paths()
	var ys := []
	for l in [l1, l2, l3]:
		ys.append(_y_at_x(view.drawn_paths[l.id], 200.0))
	ys.sort()
	check(ys[2] != INF, "every line has a straight piece at x=200 (%s)" % str(ys))
	check(ys[1] - ys[0] >= view.LINE_GAP - 0.5 and ys[2] - ys[1] >= view.LINE_GAP - 0.5, "three distinct tracks %s" % str(ys))
	var end: Vector2 = view.drawn_paths[l2.id][view.drawn_paths[l2.id].size() - 1]
	check(end.distance_to(Vector2(400, 500)) < 0.5, "the part only l2 uses is not shifted")
	var lone := empty_sim()
	var p = add(lone, K.HUB, 100)
	var q = add(lone, K.HUB, 300)
	var only := lone._create_line(p.id, q.id, SMALL, { "path": straight, "length": 200.0 })
	view.sim = lone
	view.compute_paths()
	check(view.drawn_paths[only.id] == straight, "a single line stays where it is")
	view.free()

# --- Grid rules from the play-test meeting --------------------------------------

## Full state including line geometry and money, for all-or-nothing checks.
func _full_state(s: Sim) -> String:
	var out := _state(s)
	var ids := s.lines.keys()
	ids.sort()
	for id in ids:
		var l = s.lines[id]
		out += "|%d:%d-%d s%d p%.3f t%s %s" % [id, l.a, l.b, l.size, l.paid, l.refund_token, str(l.path)]
	return out

func _autos_of(s: Sim, id: int) -> Array:
	return s.lines.values().filter(func(l): return l.auto and (l.a == id or l.b == id))

func test_storage_joins_a_park_cluster_for_free_and_undo_removes_the_links() -> void:
	print("storage next to parks joins the cluster")
	var s := empty_sim()
	var c := Geo.project(9.5, 53.0)
	var w1: int = s.place(K.WIND, c).node_id
	var w2: int = s.place(K.WIND, c + Vector2(30, 0)).node_id
	var before := _full_state(s)
	var at := c + Vector2(15, 20)
	check(s.auto_link_partners(K.BATTERY, at) == [w1, w2], "preview lists both parks")
	var b := s.place(K.BATTERY, at)
	check(b.ok, "storage placed")
	var links := _autos_of(s, b.node_id)
	check(links.size() == 2, "linked to both parks (got %d)" % links.size())
	check(s.inventory.line_small == 5 and s.inventory.line_big == 5, "no line token used")
	check(links.all(func(l): return l.capacity >= Config.LINE_CAPACITY[BIG] * 0.95), "links are no bottleneck")
	s.solve(0.0)
	check(s.nodes[b.node_id].battery_flow > 0.0, "storage charges from the parks")
	print("storage: a park next to a storage links to it, two storages alone do not")
	var w3: int = s.place(K.WIND, at + Vector2(-5, 30)).node_id
	check(s.parallel_count(w3, b.node_id) == 1, "new park links to the storage")
	var b2 := s.place(K.BATTERY, at + Vector2(200, 0))
	var b3 := s.place(K.BATTERY, at + Vector2(225, 0))
	check(b2.ok and b3.ok and s.parallel_count(b2.node_id, b3.node_id) == 0, "storage alone does not link to storage")
	print("storage: undo removes its links again")
	for i in 4:
		check(s.undo().ok, "undo %d" % i)
	check(_full_state(s).get_slice("|", 1) == before.get_slice("|", 1), "lines as before the storage")
	check(s.inventory.battery == 5 and s.inventory.wind == 3, "tokens back")
	check(_autos_of(s, w1).size() == 1, "only the park-park link left")

func _line_world() -> Array:
	var s := empty_sim()
	var a = s._new_node(K.COAL, Vector2(480, 400), "A")
	var b = s._new_node(K.INDUSTRY, Vector2(720, 400), "B")
	b.base_demand = 3.0
	return [s, a, b]

func test_hub_on_a_line_is_put_into_it_and_undo_restores_the_line() -> void:
	print("hub on a line: the line is split, no extra line token")
	var w := _line_world()
	var s: Sim = w[0]
	var a = w[1]
	var b = w[2]
	var r := s.build_line(a.id, b.id, BIG)
	check(r.ok, "line built")
	var old = s.lines[r.line_id]
	var old_path: PackedVector2Array = old.path
	var before := _full_state(s)
	var click := Vector2(600, 405)
	var pv := s.place_preview(K.HUB, click)
	check(pv.ok and pv.get("splits_line", -1) == r.line_id, "preview says it goes into the line")
	check(pv.pos.distance_to(Vector2(600, 400)) < 0.01, "preview snaps onto the line")
	check(s.place_preview(K.HUB, Vector2(600, 400 + Config.SPLIT_SNAP_PX + 3)).get("splits_line", -1) == -1, "farther away: no split")
	var p := s.place(K.HUB, click)
	check(p.ok, "hub placed")
	var hub = s.nodes[p.node_id]
	check(hub.pos.distance_to(Vector2(600, 400)) < 0.01, "hub sits on the line")
	check(not s.lines.has(r.line_id), "old line replaced")
	check(s.lines.size() == 2, "two lines (got %d)" % s.lines.size())
	check(s.parallel_count(a.id, hub.id) == 1 and s.parallel_count(hub.id, b.id) == 1, "A-hub and hub-B")
	check(s.lines.values().all(func(l): return l.size == BIG), "same size")
	near(s.lines.values().reduce(func(acc, l): return acc + l.length_px, 0.0), old.length_px, "lengths add up", 0.1)
	check(s.inventory.line_big == 4 and s.inventory.hub == 4, "only the hub token used")
	s.solve(0.0)
	check(b.served_ratio() > 0.99, "power still flows through the hub")
	print("hub on a line: undo gives the very same line back")
	check(s.undo().ok, "undone")
	check(_full_state(s) == before, "state exactly as before")
	check(s.lines[r.line_id] == old and old.path == old_path and old.size == BIG, "same line object, path and size")
	check(not s.nodes.has(p.node_id) and s.inventory.hub == 5, "hub gone, token back")
	print("hub on a line: demolishing the hub refunds per line")
	var p2 := s.place(K.HUB, click)
	s.remove_node(p2.node_id)
	check(s.lines.is_empty(), "both halves gone with the hub")
	check(s.inventory.line_big == 5 and s.inventory.hub == 5, "one big line and the hub back, nothing extra")

func test_battery_on_a_line_splits_it_and_joins_parks() -> void:
	print("storage on a line next to a park")
	var w := _line_world()
	var s: Sim = w[0]
	var a = w[1]
	var b = w[2]
	var r := s.build_line(a.id, b.id, SMALL)
	var park := s.place(K.SOLAR, Vector2(600, 430))
	check(park.ok, "park placed below the line")
	var before := _full_state(s)
	var p := s.place(K.BATTERY, Vector2(600, 403))
	check(p.ok and p.get("splits_line", -1) == r.line_id, "storage put into the line")
	check(s.parallel_count(a.id, p.node_id) == 1 and s.parallel_count(p.node_id, b.id) == 1, "split")
	check(s.parallel_count(p.node_id, park.node_id) == 1, "and linked to the park")
	check(s.undo().ok and _full_state(s) == before, "undo restores line and removes the link")

func test_refused_placement_on_a_line_changes_nothing() -> void:
	print("placement on a line: refused paths change nothing")
	var w := _line_world()
	var s: Sim = w[0]
	var a = w[1]
	var b = w[2]
	var r := s.build_line(a.id, b.id, SMALL)
	var before := _full_state(s)
	var close := s.place(K.HUB, Vector2(490, 404))
	check(not close.ok and close.reason.contains("Zu nah"), "snapped point too close to an end: " + close.reason)
	check(_full_state(s) == before, "nothing changed")
	s.inventory.hub = 0
	var before_none := _full_state(s)
	var none := s.place(K.HUB, Vector2(600, 404))
	check(not none.ok and _full_state(s) == before_none, "no hub token: refused, nothing changed")
	s.inventory.hub = 5
	var wind := s.place(K.WIND, Vector2(600, 404))
	check(wind.ok and not wind.has("splits_line") and s.lines.has(r.line_id), "a park never splits a line")
	print("placement on a line: mountain rule applies at the snapped point")
	var t := empty_sim()
	var harz: Vector2 = Geo.project(10.65, 51.75)
	var x = t._new_node(K.HUB, harz + Vector2(-80, 0), "x")
	var y = t._new_node(K.HUB, harz + Vector2(80, 0), "y")
	var through := t._create_line(x.id, y.id, SMALL, { "path": PackedVector2Array([x.pos, y.pos]), "length": 160.0 })
	var before_t := _full_state(t)
	var m := t.place(K.HUB, harz + Vector2(0, 5))
	check(not m.ok and m.reason.contains("Harz"), "refused in the Harz: " + m.reason)
	check(_full_state(t) == before_t and t.lines.has(through.id), "line untouched")
	print("placement on a line: an auto link is never split")
	var u := empty_sim()
	var c := Geo.project(9.5, 53.0)
	u.place(K.WIND, c)
	u.place(K.WIND, c + Vector2(36, 0))
	var pv := u.place_preview(K.HUB, c + Vector2(18, 2))
	check(not pv.has("splits_line"), "auto link not split")

func test_split_line_refunds_like_the_whole_line() -> void:
	print("split line: money refund split by length")
	var w := _line_world()
	var s: Sim = w[0]
	s.mode = Config.Mode.MONEY
	for key in s.inventory:
		s.inventory[key] = 0
	s.money = 100.0
	var r := s.build_line(w[1].id, w[2].id, SMALL)
	var price: float = r.cost
	check(price > 0.0, "line paid with money")
	var p := s.place(K.HUB, Vector2(560, 401))
	check(p.ok, "hub bought")
	var halves := s.lines.values()
	near(halves[0].paid + halves[1].paid, price, "halves carry the full price", 0.001)
	var money_before := s.money
	s.remove_node(p.node_id)
	near(s.money - money_before, (price + Config.PRICE.hub) * Config.REFUND_SHARE, "refund as for line + hub", 0.001)
	print("split line: tokens, upgrading the token-free half gives nothing back")
	var t := _line_world()
	var u: Sim = t[0]
	u.build_line(t[1].id, t[2].id, SMALL)
	var h := u.place(K.HUB, Vector2(600, 400))
	var free_half = u.lines.values().filter(func(l): return not l.refund_token)
	check(free_half.size() == 1, "one half carries no token")
	var small: int = u.inventory.line_small
	check(u.upgrade_line(free_half[0].id).ok, "upgraded")
	check(u.inventory.line_small == small and u.inventory.line_big == 4, "no small token back, big used")
	check(free_half[0].refund_token, "now paid with a big token")
	check(u.undo().ok and not free_half[0].refund_token and u.inventory.line_big == 5, "undo restores it")
	u.remove_node(h.node_id)
	check(u.inventory.line_small == 5 and u.inventory.hub == 5, "demolishing the hub: one small line back, no extra")

func _min_dist(path: PackedVector2Array, q: Vector2) -> float:
	var best := INF
	for i in path.size() - 1:
		best = minf(best, Geometry2D.get_closest_point_to_segment(q, path[i], path[i + 1]).distance_to(q))
	return best

## Play-test: Rhein-Ruhr -> Berlin ran straight through Hannover and looked
## connected there.
func test_routes_keep_clear_of_other_places() -> void:
	print("routing: a line does not run through other places")
	var ruhr := Geo.project(7.15, 51.48)
	var berlin := Geo.project(13.4, 52.52)
	var hannover := Geo.project(9.73, 52.37)
	var plain := Geo.route(ruhr, berlin)
	check(_min_dist(plain.path, hannover) < Config.ROUTE_NODE_CLEARANCE, "without obstacles it passes Hannover (the bug)")
	check(plain.has("blocked_by") and plain.blocked_by == "", "Geo.route still works without obstacles")
	var s := empty_sim()
	var r_id: int = s._new_node(K.INDUSTRY, ruhr, "Rhein-Ruhr").id
	var b_id: int = s._new_node(K.HOUSING, berlin, "Berlin").id
	s._new_node(K.HOUSING, hannover, "Hannover")
	var pv := s.line_preview(r_id, b_id, BIG)
	check(pv.ok, "line possible")
	check(_min_dist(pv.path, hannover) >= Config.ROUTE_NODE_CLEARANCE, "keeps clear of Hannover (%.0f px)" % _min_dist(pv.path, hannover))
	check(Geo.path_blocked_by(pv.path) == "", "and of mountains")
	var built := s.build_line(r_id, b_id, BIG)
	check(s.lines[built.line_id].path == pv.path, "the built line takes the previewed route")
	check(pv.path[0] == ruhr and pv.path[pv.path.size() - 1] == berlin, "route still ends at both places")

func test_route_without_a_free_candidate_keeps_the_old_choice() -> void:
	print("routing: if every candidate passes a place, the old route stays")
	var a := Vector2(500, 400)
	var b := Vector2(700, 300)
	var old := Geo.route(a, b)
	# Obstacles on every candidate: next to both ends' first steps.
	var obstacles := PackedVector2Array([a + Vector2(12, 0), a + Vector2(8, -8), a + Vector2(10, -4)])
	var r := Geo.route(a, b, obstacles)
	check(r.path == old.path, "same path as without obstacles")
	check(r.passes_node, "and it says so")
	var mid := Geo.route(a, b, PackedVector2Array([a + (b - a) * 0.5 + Vector2(0, 0)]))
	check(not mid.passes_node and _min_dist(mid.path, a + (b - a) * 0.5) >= Config.ROUTE_NODE_CLEARANCE, "single obstacle avoided")

func test_spawns_take_turns_between_north_middle_and_south() -> void:
	print("spawns: tiers in order, regions take turns")
	for t in [1, 2, 3]:
		var regions := {}
		for place in Geo.PLACES:
			if place.tier == t:
				regions[Geo.region(place)] = true
		check(regions.size() == 3, "tier %d has north, middle and south (%s)" % [t, str(regions.keys())])
	for seed_value in [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]:
		var s := Sim.new()
		s.start(Config.Mode.TOKENS, seed_value)
		var pool := s.spawn_pool
		var ok_tiers := true
		for i in pool.size() - 1:
			if pool[i].tier > pool[i + 1].tier:
				ok_tiers = false
		check(ok_tiers, "seed %d: tiers stay in order" % seed_value)
		var first3 := {}
		for i in 3:
			first3[Geo.region(pool[i])] = true
		check(first3.size() == 3, "seed %d: first three spawns from three regions" % seed_value)
		for i in 5:
			check(Geo.region(pool[i]) != Geo.region(pool[i + 1]), "seed %d: spawn %d and %d from different regions" % [seed_value, i + 1, i + 2])
		# Play the first two days and look at what actually appeared.
		var start_names := {}
		for n in s.nodes.values():
			start_names[n.name] = true
		while s.hour_total < Config.START_HOUR + 48.0 and s.state != "lost":
			if s.state == "upgrade":
				s.choose_upgrade(0)
			for n in s.nodes.values():
				n.pressure = 0.0
			s.advance(1.0)
		var seen := {}
		for n in s.nodes.values():
			if start_names.has(n.name):
				continue
			for place in Geo.PLACES:
				if place.name == n.name:
					seen[Geo.region(place)] = true
		check(seen.has("north") and seen.has("south"), "seed %d: first two days bring north and south (%s)" % [seed_value, str(seen.keys())])
	var a := Sim.new()
	a.start(Config.Mode.TOKENS, 1)
	var b := Sim.new()
	b.start(Config.Mode.TOKENS, 1)
	check(a.spawn_pool.map(func(p): return p.name) == b.spawn_pool.map(func(p): return p.name), "same seed, same order")

func test_frankfurt_is_a_constant_demand_area() -> void:
	print("Frankfurt/Rhein-Main")
	var found := {}
	for place in Geo.PLACES:
		if place.name == "Frankfurt/Rhein-Main":
			found = place
	check(not found.is_empty(), "Frankfurt is on the map")
	check(found.get("kind", -1) == K.INDUSTRY and absf(found.get("demand", 0.0) - 3.0) < 0.01, "constant demand, 3 GW")
	check(Geo.region(found) == "middle", "in the middle region")
# --- Power mix per consumer and per line -------------------------------------

func mix_sum(n) -> float:
	return n.delivered_by[G] + n.delivered_by[ST] + n.delivered_by[CO]

func test_power_mix_per_consumer_green_before_coal() -> void:
	print("power mix: green first, coal fills the gap")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var c = add(s, K.COAL, 420)
	var ind = add(s, K.INDUSTRY, 400, 6.0)
	s.build_line(sol.id, ind.id, BIG)
	s.build_line(c.id, ind.id, BIG)
	s.solve(0.0)
	near(ind.delivered_by[G], sol.produced, "all solar output reaches the industry as green")
	near(ind.delivered_by[G], Config.RATED[K.SOLAR], "solar used in full before coal")
	near(ind.delivered_by[CO], ind.demand - Config.RATED[K.SOLAR], "coal only the rest")
	near(ind.delivered_by[ST], 0.0, "no storage")
	near(mix_sum(ind), ind.delivered, "sum of sources = delivered", 0.001)
	near(ind.delivered_by[CO], c.produced, "coal booked = coal produced")

func test_power_mix_with_shortage_sums_to_delivered() -> void:
	print("power mix: shortage")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var c = add(s, K.COAL, 420)
	var ind = add(s, K.INDUSTRY, 400, 9.0)
	var home = add(s, K.HOUSING, 440, 2.0)
	s.build_line(sol.id, ind.id, BIG)
	var r := s.build_line(c.id, ind.id, SMALL)
	s.build_line(c.id, home.id, SMALL)
	s.solve(0.0)
	check(ind.delivered < ind.demand - 0.1, "industry short (%.2f of %.2f)" % [ind.delivered, ind.demand])
	for n in [ind, home]:
		near(mix_sum(n), n.delivered, "%s: sources sum to delivered" % n.name, 0.001)
	near(ind.delivered_by[CO], s.lines[r.line_id].capacity, "coal limited by the small line")
	near(ind.delivered_by[G], Config.RATED[K.SOLAR], "all solar used")
	near(home.delivered_by[G], 0.0, "no green path to the housing")
	var total := 0.0
	for n in [ind, home]:
		total += n.delivered_by[CO]
	near(total, s.now_coal, "coal per consumer adds up to the national coal figure", 0.001)

func test_power_mix_is_reset_every_solve() -> void:
	print("power mix: reset each solve")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var c = add(s, K.COAL, 420)
	var ind = add(s, K.INDUSTRY, 400, 4.0)
	s.build_line(sol.id, ind.id, BIG)
	s.build_line(c.id, ind.id, BIG)
	s.solve(0.0)
	s.solve(0.0)
	near(mix_sum(ind), ind.delivered, "no double counting after a second solve", 0.001)
	check(ind.delivered_by[G] > 0.5, "green at noon")
	s.hour_total = 23.0
	s.solve(0.0)
	near(ind.delivered_by[G], 0.0, "no green left over at night")
	near(ind.delivered_by[CO], ind.delivered, "all coal at night")
	var empty = add(s, K.HOUSING, 600, 1.0) # not connected
	s.solve(0.0)
	near(mix_sum(empty), 0.0, "unconnected consumer gets nothing")
	near(empty.delivered, 0.0, "and delivered is 0")

func test_power_mix_from_storage_and_battery_charging_not_counted() -> void:
	print("power mix: storage at night, charging not booked")
	var s := empty_sim(Config.Mode.TOKENS, 11.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var bat = add(s, K.BATTERY, 400)
	var home = add(s, K.HOUSING, 420, 1.0)
	s.build_line(sol.id, bat.id, BIG)
	s.build_line(bat.id, home.id, BIG)
	s.advance(2.0)
	check(bat.battery_flow > 0.0 or bat.stored > 1.0, "battery charged")
	near(mix_sum(bat), 0.0, "charging is not delivered power")
	near(home.delivered_by[G], home.delivered, "at noon the housing gets solar")
	s.hour_total = 22.0
	s.solve(0.0)
	check(home.delivered_by[ST] > 0.1, "at night it gets storage (%.2f)" % home.delivered_by[ST])
	near(home.delivered_by[G], 0.0, "no solar at night")
	near(mix_sum(home), home.delivered, "sum = delivered", 0.001)

func test_power_mix_sums_in_a_whole_game() -> void:
	print("power mix: invariant over a game with spawns")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 7)
	var bad := 0
	var samples := 0
	var guard := 0
	while (s.state == "running" or s.state == "upgrade") and guard < 400:
		if s.state == "upgrade":
			s.choose_upgrade(0)
		s.advance(0.5)
		guard += 1
		var green := 0.0
		var storage := 0.0
		var coal := 0.0
		for n in s.nodes.values():
			samples += 1
			if absf(mix_sum(n) - n.delivered) > 0.001:
				bad += 1
			green += n.delivered_by[G]
			storage += n.delivered_by[ST]
			coal += n.delivered_by[CO]
		if absf(green - s.now_green) > 0.001 or absf(storage - s.now_storage) > 0.001 or absf(coal - s.now_coal) > 0.001:
			bad += 1
	check(samples > 100, "sampled %d nodes" % samples)
	check(bad == 0, "per-node mix sums to delivered and to the national totals (%d bad)" % bad)

func test_line_mix_follows_net_flow() -> void:
	print("line mix")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var c = add(s, K.COAL, 420)
	var ind = add(s, K.INDUSTRY, 400, 6.0)
	var r1 := s.build_line(sol.id, ind.id, BIG)
	var r2 := s.build_line(ind.id, c.id, BIG)
	s.solve(0.0)
	var l1 = s.lines[r1.line_id]
	var m1: Array = FlowSolver.line_mix(l1)
	near(m1[G], absf(l1.flow), "solar line carries only green")
	var l2 = s.lines[r2.line_id]
	var m2: Array = FlowSolver.line_mix(l2)
	near(m2[CO], absf(l2.flow), "coal line carries only coal, either direction")
	check(absf(l2.flow) > 0.5, "coal flows")
	# A source pushed against the net direction is netted out.
	var fake := PowerLine.new()
	fake.flow = 3.0
	fake.flow_by_source = [5.0, 0.0, -2.0]
	var m3: Array = FlowSolver.line_mix(fake)
	near(m3[G] + m3[ST] + m3[CO], 3.0, "mix sums to the net flow")
	near(m3[CO], 0.0, "backward part not shown as forward")
	fake.flow = -2.0
	fake.flow_by_source = [-0.5, 0.0, -1.5]
	var m4: Array = FlowSolver.line_mix(fake)
	near(m4[G], 0.5, "negative direction: green")
	near(m4[CO], 1.5, "negative direction: coal")
func _paths_cross(p1: PackedVector2Array, p2: PackedVector2Array, ignore: Vector2) -> bool:
	for i in p1.size() - 1:
		for j in p2.size() - 1:
			var hit = Geometry2D.segment_intersects_segment(p1[i], p1[i + 1], p2[j], p2[j + 1])
			if hit != null and (hit as Vector2).distance_to(ignore) > 1.0:
				return true
	return false

## Play-testing: a line from a park in the north-west and one from Rhein-Ruhr
## in the south-west merged toward Hannover and crossed in an X. The line that
## comes from above must stay above, whatever the line ids are, also when it
## goes on past the city, and both fan into the city.
func test_lines_merging_from_opposite_sides_do_not_cross() -> void:
	print("lines merging into a bundle from opposite sides keep their side")
	var from_north := PackedVector2Array([Vector2(100, 250), Vector2(250, 400), Vector2(400, 400)])
	var from_south := PackedVector2Array([Vector2(100, 550), Vector2(250, 400), Vector2(400, 400)])
	var past_city := PackedVector2Array([Vector2(100, 250), Vector2(250, 400), Vector2(700, 400)])
	for case in [[from_north, from_south], [from_south, from_north], [past_city, from_south], [from_south, past_city]]:
		var s := empty_sim()
		var city = add(s, K.HUB, 400)
		var lines := []
		for path in case:
			var start = s._new_node(K.HUB, path[0], "s")
			var goal: int = city.id
			if path[path.size() - 1].x > 400:
				goal = s._new_node(K.HUB, path[path.size() - 1], "far").id
			lines.append(s._create_line(start.id, goal, SMALL, { "path": path, "length": 400.0 }))
		var view = WorldView.new()
		view.sim = s
		view.compute_paths()
		var north = lines[0] if case[0][0].y < 400 else lines[1]
		var south = lines[1] if case[0][0].y < 400 else lines[0]
		var pn: PackedVector2Array = view.drawn_paths[north.id]
		var ps: PackedVector2Array = view.drawn_paths[south.id]
		var yn := _y_at_x(pn, 325.0)
		var ys := _y_at_x(ps, 325.0)
		check(yn < ys and ys - yn >= view.LINE_GAP - 0.5, "line from the north runs above (%.1f < %.1f, ids %d/%d)" % [yn, ys, north.id, south.id])
		check(not _paths_cross(pn, ps, city.pos), "the two lines do not cross (ids %d/%d)" % [north.id, south.id])
		check(ps[ps.size() - 1].distance_to(city.pos) < 0.5, "the ending line fans into the city centre")
		view.compute_paths()
		check(_y_at_x(view.drawn_paths[north.id], 325.0) == yn, "same order when drawn again")
		view.free()

## Play-testing: nobody could tell day from night, because the scenery ran its
## own clock. Now it follows the game hour, but eases over a few seconds.
func test_background_follows_the_game_clock_smoothly() -> void:
	print("background and board light follow the game clock, eased")
	near(Background.game_daylight(12.0), 1.0, "noon is day")
	near(Background.game_daylight(0.0), 0.0, "midnight is night")
	near(Background.game_daylight(23.0), 0.0, "late evening is night")
	near(Background.game_daylight(18.0), 0.5, "18:00 is dusk", 0.05)
	check(Background.game_daylight(7.0) > Background.game_daylight(6.0) and Background.game_daylight(6.0) > Background.game_daylight(5.0), "dawn brightens step by step")
	check(Background.rotor_speed(0.08) == 0.0, "rotors stand still in a calm")
	check(Background.rotor_speed(1.0) > Background.rotor_speed(0.5) and Background.rotor_speed(0.5) > 0.5, "more wind, faster rotors")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var bg = Background.new()
	bg._ready()
	var view = WorldView.new()
	view._ready()
	for v in [bg, view]:
		v.sim = s
		v._process(0.016)
		near(v.daylight(), 1.0, "%s: a new game shows its own hour at once" % v.get_class())
	s.hour_total = 24.0 # midnight
	for v in [bg, view]:
		v._process(0.1)
		check(v.daylight() > 0.9, "%s: no jump to night (%.2f)" % [v.get_class(), v.daylight()])
		for i in 300:
			v._process(1.0 / 30.0)
		check(v.daylight() < 0.05, "%s: night after ten seconds (%.2f)" % [v.get_class(), v.daylight()])
	bg.free()

## Counts the expensive layout steps, so tests can check how often they run.
class CountingView extends "res://scripts/world_view.gd":
	var computes := 0
	var hard_hits := 0
	var solid_seen := 0
	func compute_paths() -> void:
		computes += 1
		super()
	func _hard_hit(rc: Rect2, placed: Array, solid: Array) -> bool:
		hard_hits += 1
		solid_seen += solid.size()
		return super(rc, placed, solid)

## A grid that grows like in play: parks in the zones, every new area
## connected, upgrades taken, for four days.
func _grown_sim(days: int, each_step: Callable) -> Sim:
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 5)
	var rng := RandomNumberGenerator.new()
	rng.seed = 3
	var steps := 0
	while s.day() <= days and s.state != "won":
		if s.state == "upgrade":
			s.choose_upgrade(0)
		s.advance(0.25)
		steps += 1
		for n in s.nodes.values():
			n.pressure = 0.0
		s.co2_used = 0.0
		if steps % 8 == 0:
			var zones: Array = Geo.zones()
			var z: Dictionary = zones[rng.randi_range(0, zones.size() - 1)]
			s.inventory[Sim.BUILD_KEYS[z.kind]] = 1
			var r := s.place(z.kind, z.center + Vector2(rng.randf_range(-1, 1), rng.randf_range(-1, 1)) * z.radius * 0.8)
			if r.ok:
				var p: Vector2 = s.nodes[r.node_id].pos
				var best := -1
				for n in s.nodes.values():
					if n.is_consumer() and (best == -1 or n.pos.distance_to(p) < s.nodes[best].pos.distance_to(p)):
						best = n.id
				s.inventory.line_big = 1
				s.build_line(r.node_id, best, BIG)
		for n in s.nodes.values():
			if n.is_consumer():
				var linked := false
				for l in s.lines.values():
					if l.a == n.id or l.b == n.id:
						linked = true
						break
				if not linked:
					for m in s.nodes.values():
						s.inventory.line_small = 1
						if m.id != n.id and s.build_line(n.id, m.id, SMALL).ok:
							break
		each_step.call(s)
	return s

## Play-testing: the browser build ground to a halt around the end of day 2.
## Grouping shared stretches compares every segment pair (O(n²)) and ran
## every frame; now it only runs when a line is added or removed.
func test_long_run_does_not_redo_line_paths_every_frame() -> void:
	print("long run: line paths are rebuilt only when the lines change")
	var view := CountingView.new()
	view._ready()
	var frames := [0]
	var changes := [0]
	var last_key := [""]
	var s := _grown_sim(4, func(sim):
		view.sim = sim
		for f in 4: # a few frames per sim step
			view._ensure_paths()
			frames[0] += 1
		var key := str(sim.lines.keys())
		if key != last_key[0]:
			changes[0] += 1
			last_key[0] = key
		check(view.drawn_paths.size() == sim.lines.size(), "every line has a drawn path"))
	check(s.day() >= 4 and s.lines.size() >= 20, "the grid grew (day %d, %d lines)" % [s.day(), s.lines.size()])
	check(view.computes <= changes[0] + 1, "paths rebuilt %d times for %d changes in %d frames" % [view.computes, changes[0], frames[0]])
	# A line taken away is gone from the drawing in the next frame.
	var some_id: int = s.lines.keys().filter(func(id): return not s.lines[id].auto and not s.lines[id].prebuilt)[0]
	s.remove_line(some_id)
	view._ensure_paths()
	check(not view.drawn_paths.has(some_id), "a removed line is not drawn any more")
	view.free()

func test_label_layout_only_checks_nearby_pieces() -> void:
	print("label layout tests each spot against nearby pieces only")
	var s := _grown_sim(3, func(_sim): pass)
	var view := CountingView.new()
	view._ready()
	view.sim = s
	view.show_all_numbers = true
	view.compute_paths()
	var layout: Array = view._make_layout()
	check(layout.size() >= s.nodes.size() / 2, "most labels still placed (%d of %d nodes)" % [layout.size(), s.nodes.size()])
	var avg := float(view.solid_seen) / maxi(1, view.hard_hits)
	check(avg < s.nodes.size() / 3.0, "a spot is checked against %.1f of %d pieces on average" % [avg, s.nodes.size()])
	for i in layout.size():
		for j in range(i + 1, layout.size()):
			check(not layout[i].rect.intersects(layout[j].rect), "%s and %s do not overlap" % [layout[i].key, layout[j].key])
		for n in s.nodes.values():
			var a: Rect2 = layout[i].rect
			var q := Vector2(clampf(n.pos.x, a.position.x, a.end.x), clampf(n.pos.y, a.position.y, a.end.y))
			check(q.distance_to(n.pos) >= view.node_extent(n), "%s does not cover %s" % [layout[i].key, n.name])
	view.free()

func test_slow_frames_neither_skip_game_time_nor_layout_every_frame() -> void:
	print("slow frames: bounded game time per frame, labels not every frame")
	# A 60 s gap (browser tab in the background) at 2x used to be 19 game
	# hours in one frame: hundreds of flow solves at once and a skipped day.
	var h := Main.sim_hours_for_frame(60.0, 3)
	check(h <= 0.1 * 24.0 / Config.REAL_SECONDS_PER_DAY * 2.0 + 0.0001, "60 s frame advances %.3f game hours" % h)
	near(Main.sim_hours_for_frame(1.0 / 60.0, 2), 24.0 / Config.REAL_SECONDS_PER_DAY / 60.0, "a normal frame keeps the normal speed", 0.00001)
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 5)
	var hour := s.hour_total
	s.advance(Main.sim_hours_for_frame(600.0, 3))
	check(s.state == "running" and s.hour_total - hour < 0.2, "no day skipped after a long gap (%.2f h)" % (s.hour_total - hour))
	# Frames of 0.5 s each: the layout waits a few frames instead of running every frame.
	var view = WorldView.new()
	view.sim = s
	var sig: String = view._signature()
	view._layout_sig = sig
	var runs := 0
	for f in 30:
		view._process(0.5)
		if view.layout_due(sig):
			runs += 1
			view._layout_age = 0.0
			view._layout_frames = 0
	check(runs <= 30 / view.LAYOUT_MIN_FRAMES, "labels laid out %d times in 30 slow frames" % runs)
	view._layout_sig = "other"
	check(view.layout_due(sig), "a visible change lays out at once")
	view.free()

# --- Öko-Korridor and achievements ---------------------------------------------

## A sim one hour before the end of the given day, with today's totals set.
func day_end_sim(day: int, share: float) -> Sim:
	var s := empty_sim(Config.Mode.TOKENS, day * 24.0 - 0.5)
	s.day_delivered = 100.0
	s.day_green = share * 100.0
	return s

func test_eco_corridor_sets_the_number_of_choices() -> void:
	print("öko-korridor: the day's green share sets the evening pick")
	check(Sim.eco_tier_for(0.39) == Config.EcoTier.LOW, "39 % is below")
	check(Sim.eco_tier_for(0.4) == Config.EcoTier.NORMAL and Sim.eco_tier_for(0.7) == Config.EcoTier.NORMAL, "40 and 70 % are inside")
	check(Sim.eco_tier_for(0.71) == Config.EcoTier.HIGH, "71 % is above")
	# Play-test 2: CO₂ counts too. More than a day's share of the budget
	# costs one step, but never below the lowest.
	check(Sim.eco_tier_for(0.8, 1.2) == Config.EcoTier.NORMAL, "green but too much CO2: one step down")
	check(Sim.eco_tier_for(0.5, 1.2) == Config.EcoTier.LOW, "corridor and too much CO2: low")
	check(Sim.eco_tier_for(0.3, 2.0) == Config.EcoTier.LOW, "never below low")
	check(Sim.eco_tier_for(0.8, 0.9) == Config.EcoTier.HIGH, "inside the daily CO2 share: no change")
	check(Hud.eco_summary(3, 0.8, Config.EcoTier.NORMAL, 1.3).contains("Zu viel CO₂"), "the dialog says why")
	# [finished day, share, upgrades offered, supply doubled, Grüner Tag reached]
	for c in [[1, 0.1, 3, false, false], [2, 0.3, 2, false, false], [2, 0.55, 3, false, true], [3, 0.8, 4, true, true]]:
		var s := day_end_sim(c[0], c[1])
		s.advance(1.0)
		var tag := "day %d at %d %%" % [c[0], roundi(c[1] * 100)]
		check(s.state == "upgrade", tag + ": evening pick")
		near(s.eco_share, c[1], tag + ": share kept for the dialog", 0.001)
		check(s.upgrade_choices.size() == c[2], tag + ": %d upgrades (got %d)" % [c[2], s.upgrade_choices.size()])
		check((s.supply_choices[0].give.wind == 2) == c[3], tag + ": supply doubled = %s" % c[3])
		check(("eco_day" in s.achieved) == c[4], tag + ": Grüner Tag = %s" % c[4])
		near(s.co2_budget, Config.CO2_BUDGET_GWH + (150.0 if c[4] else 0.0), tag + ": CO2 budget", 0.001)
		check(s.day_delivered == 0.0 and s.day_green == 0.0, tag + ": new day starts at zero")
		var text := Hud.eco_summary(c[0], s.eco_share, s.eco_tier)
		check(text.contains("%d %%" % roundi(c[1] * 100)) and (c[0] == 1) == text.contains("Ab Tag 2"), tag + ": dialog line: " + text)
	check(Config.DAILY_SUPPLY[0].give.wind == 1, "the doubled pick does not change the config")
	# Choosing on a green day: the doubled supply item really arrives.
	var s := day_end_sim(3, 0.9)
	s.advance(1.0)
	var wind: int = s.inventory.wind
	var up_wind: int = s.upgrade_choices[0].get("give", {}).get("wind", 0)
	s.choose_upgrade(0, 0)
	check(s.inventory.wind == wind + 2 + up_wind, "two wind parks from the doubled supply")
	# The CO2 bar follows the raised budget.
	s.co2_used = 165.0
	near(s.co2_share(), 165.0 / (Config.CO2_BUDGET_GWH + 150.0), "CO2 share uses the raised budget", 0.0001)

func test_day_share_counts_only_today() -> void:
	print("öko-korridor: today's share from real power")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	var c = add(s, K.COAL, 420)
	var ind = add(s, K.INDUSTRY, 400, Config.RATED[K.SOLAR] * 2.0)
	s.build_line(sol.id, ind.id, BIG)
	s.build_line(c.id, ind.id, BIG)
	s.advance(1.0)
	check(s.day_delivered > 0.0, "delivered power is counted")
	near(s.day_green_share(), s.day_green / s.day_delivered, "share is green over delivered", 0.0001)
	check(s.day_green_share() > 0.0 and s.day_green_share() < 1.0, "midday mix of sun and coal (%.2f)" % s.day_green_share())

func test_two_solar_parks_unlock_a_bonus_once_and_undo_takes_it_back() -> void:
	print("erfolg: Sonnenseite, once, and undo takes the reward back")
	var s := empty_sim()
	s.inventory.solar = 2
	var at := Geo.project(11.5, 48.6)
	check(s.place(K.SOLAR, at).ok, "first solar park")
	check(s.achieved.is_empty(), "one park is not enough")
	check(s.place(K.SOLAR, at + Vector2(30, 0)).ok, "second solar park")
	check(s.achieved == ["solar_2"], "Sonnenseite reached")
	check(s.inventory.solar == 1, "reward: one solar park")
	check(s.events.any(func(e): return e.text.contains("Sonnenseite")), "a toast tells the player")
	check(s.undo().ok, "second park undone")
	check(s.achieved.is_empty(), "undo takes the achievement back")
	check(s.inventory.solar == 1, "only the undone park's own token is back, not the reward too")
	check(s.place(K.SOLAR, at + Vector2(30, 0)).ok, "built again")
	check(s.achieved == ["solar_2"] and s.inventory.solar == 1, "reached again, paid once")
	check(s.place(K.SOLAR, at + Vector2(60, 0)).ok, "third park")
	check(s.achieved == ["solar_2"] and s.inventory.solar == 0, "no second reward")

func test_coal_shutdown_unlocks_kohleausstieg_once() -> void:
	print("erfolg: Kohleausstieg once")
	var s := empty_sim()
	var c1 = add(s, K.COAL, 400)
	var c2 = add(s, K.COAL, 500)
	var battery: int = s.inventory.battery
	check(s.shutdown_coal(c1.id), "first plant shut down")
	check("coal_off" in s.achieved and s.inventory.battery == battery + 1, "Kohleausstieg: one storage")
	check(s.shutdown_coal(c2.id), "second plant shut down")
	check(s.inventory.battery == battery + 1 and s.achieved.size() == 1, "no second reward")

func test_achievements_and_eco_result_survive_save_and_load() -> void:
	print("erfolge and öko result in the save")
	var s := day_end_sim(2, 0.8)
	s.start(Config.Mode.TOKENS, 4)
	s.hour_total = 47.5
	s.day_delivered = 100.0
	s.day_green = 80.0
	s.advance(1.0)
	check(s.state == "upgrade" and s.eco_tier == Config.EcoTier.HIGH, "green evening")
	s.co2_used = 10.0
	var back = SaveGame.from_json(SaveGame.to_json(s))
	check(back != null, "loads")
	if back == null:
		return
	check(back.achieved == s.achieved and back.achieved.has("eco_day"), "achievements kept")
	near(back.co2_budget, s.co2_budget, "raised CO2 budget kept", 0.0001)
	check(back.eco_tier == Config.EcoTier.HIGH and back.upgrade_choices.size() == 4, "four choices still offered after loading")
	check(back.supply_choices[0].give.wind == 2, "doubled supply still offered after loading")

func test_long_words_shrink_instead_of_breaking() -> void:
	print("text: a word too wide for its card gets a smaller font, not a break")
	var font: Font = preload("res://scripts/ui/fonts.gd").heading(750, 14)
	var word := "Hochtemperaturseile"
	var wide := font.get_string_size(word, HORIZONTAL_ALIGNMENT_LEFT, -1, 17).x
	var width := wide - 20.0
	var size := Hud.fit_font_size(font, "+1 " + word, width, 17, 11)
	check(size < 17, "smaller than 17 (got %d)" % size)
	check(font.get_string_size(word, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x <= width, "the word fits in one line at %d" % size)
	check(Hud.fit_font_size(font, "Größere Rotoren", width, 17, 11) == 17, "short words keep the size")
	check(Hud.fit_font_size(font, word, 5.0, 17, 11) == 11, "never below the minimum")

func test_stats_lists_busiest_lines_and_curtailed_parks() -> void:
	print("statistics window: busiest lines, curtailed parks, week")
	var Stats = preload("res://scripts/ui/stats_panel.gd")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var ind = add(s, K.INDUSTRY, 400, 4.0)
	ind.name = "Rhein-Ruhr"
	var sol = add(s, K.SOLAR, 380, 0.0, 1.0)
	sol.name = Config.KIND_NAMES[K.SOLAR]
	var w = add(s, K.WIND, 430, 0.0, 1.0)
	w.name = Config.KIND_NAMES[K.WIND]
	var small := s.build_line(sol.id, ind.id, SMALL)
	var big := s.build_line(w.id, ind.id, BIG)
	s.solve(0.0)
	check(Stats.place_name(s, sol) == "Solarpark bei Rhein-Ruhr", "a park is named after the nearest area (%s)" % Stats.place_name(s, sol))
	check(Stats.place_name(s, ind) == "Rhein-Ruhr", "an area keeps its own name")
	var rows: Array = Stats.busiest_lines(s)
	check(rows.size() == 2, "both working lines listed")
	for i in rows.size() - 1:
		check(s.lines[rows[i].line].load_ratio() >= s.lines[rows[i + 1].line].load_ratio(), "fullest line first")
	var full: Array = rows.filter(func(r): return r.alert)
	check(full.size() == 1 and full[0].line == small.line_id, "the small line from the 5 GW park is full")
	var parks: Array = Stats.curtailed_parks(s)
	check(not parks.is_empty() and parks[0].node == sol.id, "the solar park behind the full line is curtailed first")
	for r in parks:
		check(s.nodes[r.node].curtailed > 0.05, "only parks that really lose power")
	var week: Array = Stats.week_rows(s)
	check(week.any(func(r): return r.title == "Gebiete versorgt"), "week tab says how many areas are served")

func test_new_area_moves_off_a_line() -> void:
	print("play-test 2: a new area does not appear on top of a line")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 3)
	var place: Dictionary = s.spawn_pool[0]
	var spot := Geo.project(place.lon, place.lat)
	check(s.spawn_pos(place) == spot, "free spot: the real place")
	# Two hubs with a line straight through the place.
	s.inventory.line_small = 1
	var h1 = s._new_node(K.HUB, spot + Vector2(0, -50), "a")
	var h2 = s._new_node(K.HUB, spot + Vector2(0, 50), "b")
	check(s.build_line(h1.id, h2.id, SMALL).ok, "a line across the place")
	var moved := s.spawn_pos(place)
	check(moved != spot and moved.distance_to(spot) <= Config.SPAWN_SHIFT_MAX + 0.1, "moved, but at most %d px (%.1f)" % [Config.SPAWN_SHIFT_MAX, moved.distance_to(spot)])
	check(s._spawn_spot_free(moved), "the new spot is clear of lines and pieces")
	s.hour_total = s.next_spawn_at - 1.0
	check(s.upcoming().pos == moved, "the warning ghost shows the moved spot")
	s.advance(1.5)
	var n = null
	for m in s.nodes.values():
		if m.name == place.name:
			n = m
	check(n != null and n.pos == moved, "the area appears there")
	check(n != null and s.parallel_count(n.id, h1.id) + s.parallel_count(n.id, h2.id) >= 1, "and the Umspannwerk next to it connects it for free")

func test_buerger_pv_can_be_removed_and_undone() -> void:
	print("play-test 2: Bürger-PV can be taken off again")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var home = add(s, K.HOUSING, 400, 2.0)
	check(not s.remove_buerger_pv(home.id).ok, "nothing to remove yet")
	s.inventory.buerger_pv = 1
	check(s.apply_buerger_pv(home.id).ok, "put on")
	near(home.rooftop_pv, Config.BUERGER_PV_RATED, "one package")
	check(Config.BUERGER_PV_RATED <= 0.75, "weaker than before (play-test: felt like half a town)")
	near(s.rooftop_now(home), Config.BUERGER_PV_RATED, "at noon the roofs make their peak")
	near(s.gross_demand(home) - s.rooftop_now(home), home.demand, "the grid covers the rest")
	check(s.remove_buerger_pv(home.id).ok, "taken off")
	check(home.rooftop_pv == 0.0 and s.inventory.buerger_pv == 1, "token back in the inventory")
	check(s.undo().ok, "undo")
	near(home.rooftop_pv, Config.BUERGER_PV_RATED, "back on the roofs")
	check(s.inventory.buerger_pv == 0, "token used again")

func test_wind_is_calmer_and_has_a_forecast() -> void:
	print("play-test 2: calmer wind and a forecast")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 8)
	var biggest_day_swing := 0.0
	for d in 7:
		var lo := 1.0
		var hi := 0.0
		for h in 24:
			var w := s.wind_at(Config.START_HOUR + d * 24 + h)
			lo = minf(lo, w)
			hi = maxf(hi, w)
			check(w >= Config.WIND_MIN and w <= Config.WIND_MAX, "inside the range")
		biggest_day_swing = maxf(biggest_day_swing, hi - lo)
	check(biggest_day_swing < 0.7, "no day swings from calm to storm (largest %.2f)" % biggest_day_swing)
	check(Hud.wind_forecast(0.6, 0.2).contains("flaut ab"), "a coming calm is named")
	check(Hud.wind_forecast(0.3, 0.7).contains("frischt auf"), "rising wind is named")
	check(Hud.wind_forecast(0.5, 0.52).contains("bleibt"), "steady wind")
	check(Hud.wind_level(0.8)[0] == "stark" and Hud.wind_level(0.5)[0] == "mittel" and Hud.wind_level(0.2)[0] == "schwach", "wind is named in words")
	check(Hud.wind_level(0.2)[1] != Hud.wind_level(0.8)[1], "weak and strong wind have different colours")
	near(s.wind(), s.wind_at(s.hour_total), "the forecast uses the same weather", 0.0001)

func test_storage_carries_an_evening() -> void:
	print("play-test 2: one storage carries 4 GW through a 10 h night")
	check(Config.BATTERY_CAPACITY / Config.RATED[K.BATTERY] >= 10.0, "full power for at least 10 h")
	check(Config.DAILY_SUPPLY.any(func(x): return x.give.has("battery")), "storage is a daily supply pick")

func test_solar_zones_are_buildable() -> void:
	print("play-test 2: zones lie on buildable land, not on mountains or towns")
	for z in Geo.zones():
		if z.kind != K.SOLAR: # coast wind zones reach into the sea on purpose
			continue
		var bad := 0
		var n := 0
		for i in 32:
			for k in [0.3, 0.65, 1.0]:
				var p: Vector2 = z.center + Vector2.from_angle(i * TAU / 32) * z.radius * k
				n += 1
				if not Geo.is_land(p) or Geo.mountain_at(p) != "":
					bad += 1
		check(bad <= n * 0.2, "%s: at most a fifth off land or on mountains (%d of %d)" % [z.name, bad, n])
		check(Geo.mountain_at(z.center) == "", "%s: centre not on a mountain" % z.name)

func test_line_colour_follows_load() -> void:
	print("play-test 2: line colour by load")
	check(WorldView.load_color(0.2) == Config.C_GREEN, "low load is green")
	var mid := WorldView.load_color(0.8)
	check(mid.is_equal_approx(Config.C_AMBER), "80 % is amber")
	check(WorldView.load_color(1.0).is_equal_approx(Config.C_DANGER), "full is red")
	check(WorldView.load_color(0.9).r > WorldView.load_color(0.6).r - 0.01 and WorldView.load_color(0.9).g < WorldView.load_color(0.6).g, "redder as it fills")

func test_plants_show_where_their_power_goes() -> void:
	print("play-test 2: a plant shows where its power goes")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 300, 0.0, 1.0)
	var a = add(s, K.INDUSTRY, 420, 1.0)
	var b = add(s, K.INDUSTRY, 560, 1.5)
	s.build_line(sol.id, a.id, BIG)
	s.build_line(a.id, b.id, BIG)
	s.solve(0.0)
	var dest: Array = s.destinations(sol.id)
	var sum := 0.0
	for d in dest:
		sum += d[1]
	near(sum, sol.produced, "everything the park feeds in arrives somewhere", 0.02)
	check(dest.size() == 2 and dest[0][0] == b.id, "the bigger customer first, through the town in between")
	near(dest[0][1], b.delivered_by[0], "the far town gets its green part from this park", 0.02)
	check(s.destinations(a.id).is_empty(), "a town is no plant")

func test_green_split_into_wind_and_sun() -> void:
	print("play-test 2: top bar splits Ökostrom into wind and sun")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var sol = add(s, K.SOLAR, 300, 0.0, 1.0)
	var w = add(s, K.WIND, 330, 0.0, 1.0)
	var ind = add(s, K.INDUSTRY, 420, 20.0)
	s.build_line(sol.id, ind.id, BIG)
	s.build_line(w.id, ind.id, BIG)
	s.solve(0.0)
	var split: Array = s.green_split()
	near(split[0] + split[1], s.now_green, "wind and sun add up to Ökostrom", 0.001)
	near(split[0] / maxf(split[1], 0.001), w.produced / maxf(sol.produced, 0.001), "split like the parks feed in", 0.01)

func test_hub_distributes_for_free() -> void:
	print("play-test 2: the Umspannwerk links nearby towns and parks for free")
	var s := empty_sim(Config.Mode.TOKENS, 12.0)
	var town = add(s, K.INDUSTRY, 400, 2.0)
	var far = add(s, K.INDUSTRY, 600, 2.0)
	var tokens_before: int = s.inventory.line_small
	var h := s.place(K.HUB, Vector2(450, 400))
	check(h.ok, "hub placed")
	check(s.parallel_count(h.node_id, town.id) == 1, "the town in reach is linked")
	check(s.parallel_count(h.node_id, far.id) == 0, "the far town is not")
	check(s.inventory.line_small == tokens_before, "no line token used")
	var w := s.place(K.WIND, Vector2(480, 400))
	check(w.ok and s.parallel_count(w.node_id, h.node_id) == 1, "a park next to the hub joins it")
	s.solve(0.0)
	check(town.delivered > 0.1, "the park's power reaches the town through the hub, no line bought")
	check(s.undo().ok and s.undo().ok, "undo park and hub")
	check(s.lines.is_empty() and s.inventory.line_small == tokens_before, "undo takes the free links away, nothing left over")

func test_import_helps_at_night_but_runs_out() -> void:
	print("play-test 2: import from the neighbours")
	var full := Sim.new()
	full.start(Config.Mode.TOKENS, 3)
	check(full.nodes.values().filter(func(n): return n.kind == K.IMPORT).size() == Geo.IMPORTS.size(), "border points exist from the start")
	for n in full.nodes.values().filter(func(n): return n.kind == K.IMPORT):
		full.nodes.erase(n.id)
	var old_save := SaveGame.from_json(SaveGame.to_json(full))
	check(old_save != null and old_save.nodes.values().filter(func(n): return n.kind == K.IMPORT).size() == Geo.IMPORTS.size(), "an older save gets the border points on load")
	var s := empty_sim(Config.Mode.TOKENS, 23.0) # night, no sun
	s.noise.frequency = 0.0
	var imp = s._new_node(K.IMPORT, Vector2(300, 400), "Import")
	imp.stored = Config.IMPORT_DAY_GWH
	var ind = add(s, K.INDUSTRY, 420, 4.0)
	s.build_line(imp.id, ind.id, BIG)
	s.solve(0.0)
	near(imp.produced, Config.RATED[K.IMPORT], "delivers its full power at night")
	check(s.now_coal == 0.0 and s.now_import > 0.0, "counted as import, no coal")
	var co2: float = s.co2_used
	for i in 10:
		s.solve(1.0)
	check(s.co2_used == co2, "no CO2 for imported power")
	near(imp.stored, 0.0, "the day's import is used up after %d h" % int(Config.IMPORT_DAY_GWH / Config.RATED[K.IMPORT] + 1), 0.01)
	s.solve(0.0)
	check(imp.produced < 0.01, "then it stops")
	check(not s.can_remove_node(imp.id), "a border point cannot be torn down")
	s._end_of_day(1)
	near(imp.stored, Config.IMPORT_DAY_GWH, "full again after midnight")

func test_map_redraws_when_the_grid_changes() -> void:
	print("map layers: the grid redraws after every change")
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 3)
	var view := WorldView.new()
	view.sim = s
	var sigs := [view.net_signature()]
	check(not sigs[0].contains("%"), "the signature is built (no failed format): " + sigs[0])
	var a: int = s.nodes.keys()[0]
	var b: int = s.nodes.keys()[1]
	s.inventory["line_small"] = 5
	check(s.build_line(a, b, SMALL).ok, "a line is built")
	sigs.append(view.net_signature())
	s.undo()
	sigs.append(view.net_signature())
	view.hover_node = a
	sigs.append(view.net_signature())
	view.show_all_numbers = true
	sigs.append(view.net_signature())
	view.hover_upgrade = true
	sigs.append(view.net_signature())
	for i in range(1, sigs.size()):
		check(sigs[i] != sigs[i - 1], "change %d gives a new signature" % i)
	view.free()

## Play-test: "at 2x the energy balls jump". 30 s at 60 frames per second,
## the line load and mix change with every flow solve as at 2x: every bead
## moves exactly one frame of speed, never back, never changes colour.
func test_flow_beads_move_smoothly_at_2x() -> void:
	var fps := 60.0
	var dt := 1.0 / fps
	var solve_every := 75.0 / 24.0 / 16.0
	var total_len := 400.0
	var t: Dictionary = WorldView.new_bead_track(1, 0.0)
	var prev := {}
	var max_step := 0.0
	var backwards := 0
	var recolored := 0
	for f in int(fps * 30):
		var solve := int(floor(f * dt / solve_every))
		var load := 0.55 + 0.35 * sin(solve * 1.7) * cos(solve * 0.45)
		var comps := [3.0 + sin(solve), 1.0 + 0.8 * cos(solve * 0.7), 2.0]
		WorldView.step_beads(t, dt, load, 1, total_len, comps)
		var now := {}
		var first: int = t.next_id - t.beads.size()
		for i in t.beads.size():
			var id: int = first + i
			now[id] = t.beads[i]
			if prev.has(id):
				var step: float = t.beads[i][0] - prev[id][0]
				if step < -1e-9:
					backwards += 1
				max_step = maxf(max_step, absf(step))
				if prev[id][1] != t.beads[i][1]:
					recolored += 1
		prev = {}
		for id in now:
			prev[id] = now[id].duplicate()
	check(backwards == 0, "no bead runs backwards (%d did)" % backwards)
	check(recolored == 0, "no bead changes colour on the way (%d did)" % recolored)
	near(max_step, WorldView.BEAD_SPEED / fps, "every bead moves one frame of speed per frame", 1e-4)
	check(t.beads.size() < total_len / 16.0 + 2, "the bead list stays small")
