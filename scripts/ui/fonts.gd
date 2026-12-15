## Bundled fonts (SIL OFL 1.1, see assets/fonts/OFL-*.txt). Shipped with the
## game, so desktop and web builds look the same without internet.
extends RefCounted

const NUNITO := preload("res://assets/fonts/Nunito.ttf")
const FRAUNCES := preload("res://assets/fonts/Fraunces.ttf")

static var _cache := {}

static func _variant(base: Font, key: String, axes: Dictionary) -> FontVariation:
	if not _cache.has(key):
		var fv := FontVariation.new()
		fv.base_font = base
		var ts := TextServerManager.get_primary_interface()
		var opentype := {}
		for axis in axes:
			opentype[ts.name_to_tag(axis)] = axes[axis]
		fv.variation_opentype = opentype
		_cache[key] = fv
	return _cache[key]

## Text and numbers.
static func body(weight := 600) -> Font:
	return _variant(NUNITO, "nunito%d" % weight, { "wght": weight })

## Headings.
## opsz: optical size, small for labels on the map.
static func heading(weight := 650, opsz := 48) -> Font:
	return _variant(FRAUNCES, "fraunces%d_%d" % [weight, opsz], { "wght": weight, "opsz": opsz })
