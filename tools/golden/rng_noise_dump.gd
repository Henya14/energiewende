## Prints Godot's RandomNumberGenerator and FastNoiseLite outputs as JSON, so
## the TypeScript port can check it reproduces them exactly (golden master).
## godot --headless --path . --script res://tools/golden/rng_noise_dump.gd
extends SceneTree
const Config := preload("res://scripts/config.gd")

func _initialize() -> void:
	var out := {}
	for seed_value in [1, 3, 5, 42, 123456]:
		var rng := RandomNumberGenerator.new()
		rng.seed = seed_value
		var ints := []
		for i in range(40, 0, -1):
			ints.append(rng.randi_range(0, i))
		var noise := FastNoiseLite.new()
		noise.seed = seed_value
		noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
		noise.frequency = Config.WIND_NOISE_FREQUENCY
		var vals := []
		for k in 200:
			vals.append(noise.get_noise_1d(7.0 + k * 0.8125))
		out[str(seed_value)] = { "ints": ints, "noise": vals }
	print("JSON:" + JSON.stringify(out))
	quit()
