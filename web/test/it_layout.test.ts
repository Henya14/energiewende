// Play-test 4 (Italy): "Palermo together with the wind area and the solar area
// makes little sense, that is so much at once" and "Bari and Tarent: check the
// cities against the highlighted producer zones again, everything overlaps".
// Rule for Italy, and since then every country but Germany: no city sits
// inside a wind or solar zone. Its centre stays at
// least CLEAR px outside the zone's disc, so only the soft rim of a zone may
// touch the city's ring.
import { afterAll, describe, expect, it } from "vitest";
import * as Geo from "../src/sim/geo";
import * as Config from "../src/sim/config";
import { Kind } from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

afterAll(() => Geo.setCountry("de"));

const CLEAR = 8.0;

/** Places closer to a zone centre than its radius + CLEAR. */
function crowded(country: string): string[] {
  const bad: string[] = [];
  Geo.withCountry(country, () => {
    for (const p of Geo.PLACES) {
      const pos = Geo.project(p.lon, p.lat);
      for (const z of Geo.zones()) {
        const d = pos.distanceTo(z.center);
        if (d < z.radius + CLEAR) bad.push(`${p.name} is ${d.toFixed(0)} px from ${z.name} (needs ${(z.radius + CLEAR).toFixed(0)})`);
      }
    }
  });
  return bad;
}

describe("Italy: cities keep out of the zones", () => {
  it("every place is outside every zone disc", () => {
    expect(crowded("it")).toEqual([]);
  });

  // Play-test 4 (Henrik): "the same as the Italy thing, this crowded thing,
  // fix that too". The zones moved (at most ~36 px) or shrank a little, the
  // cities stayed. Germany keeps its map: it is the Godot original, and the
  // golden traces and ported tests pin its zones.
  for (const c of ["at", "dk", "fr", "gb", "pl", "es"]) {
    it(`${c}: every place is outside every zone disc too`, () => {
      expect(crowded(c)).toEqual([]);
    });
  }

  // Henrik, 2026-12-17: Austria's solar zone lay half on the mountains,
  // where no park can be built. Every land zone: centre off the mountains,
  // at most a fifth of its land under them.
  for (const c of ["de", "at", "dk", "fr", "it", "gb", "pl", "es"]) {
    it(`${c}: the land zones are buildable, not on the mountains`, () => {
      Geo.withCountry(c, () => {
        for (const z of Geo.zones()) {
          if (z.offshore ?? false) continue;
          expect(Geo.mountainAt(z.center), z.name).toBe("");
          let land = 0;
          let mountain = 0;
          for (let dx = -z.radius; dx <= z.radius; dx += 3) {
            for (let dy = -z.radius; dy <= z.radius; dy += 3) {
              const p = z.center.add(new Vec2(dx, dy));
              if (dx * dx + dy * dy > z.radius * z.radius || !Geo.isLand(p)) continue;
              land += 1;
              if (Geo.mountainAt(p) !== "") mountain += 1;
            }
          }
          expect(mountain / land, z.name).toBeLessThanOrEqual(0.2);
        }
      });
    });
  }

  it("the land zones lie on land, the West Sicily wind zone at sea (offshore)", () => {
    Geo.withCountry("it", () => {
      for (const z of Geo.zones()) {
        if (z.offshore ?? false) expect(Geo.isLand(z.center), z.name).toBe(false);
        else expect(Geo.isLand(z.center), z.name).toBe(true);
      }
      const west = Geo.zones().find((z) => z.name === "Westsizilien offshore");
      expect(west?.kind).toBe(Kind.WIND);
      expect(west?.offshore).toBe(true);
    });
  });

  // A player, 2026-12-21: the solar fields of Sicily and Salento lay partly in
  // the sea, where no solar park can stand.
  it("the solar fields of Sicily and Salento lie mostly on land", () => {
    Geo.withCountry("it", () => {
      for (const [name, most] of [["Sizilien", 0.1], ["Salento", 0.32]] as const) {
        const z = Geo.zones().find((q) => q.name === name)!;
        let all = 0;
        let sea = 0;
        for (let dx = -z.radius; dx <= z.radius; dx += 2) {
          for (let dy = -z.radius; dy <= z.radius; dy += 2) {
            if (dx * dx + dy * dy > z.radius * z.radius) continue;
            all += 1;
            if (!Geo.isLand(z.center.add(new Vec2(dx, dy)))) sea += 1;
          }
        }
        expect(sea / all, name).toBeLessThanOrEqual(most);
      }
    });
  });

  // Play-test 4: "In Italy you cannot put storage in the water, no offshore?"
  it("a wind park and a storage go into the sea zone and connect to Palermo", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "it");
    s.inventory = { ...s.inventory, battery: 2, wind: 2, line_small: 3, line_big: 3 };
    const sea = Geo.zones().find((z) => z.offshore)!;
    const w = s.place(Kind.WIND, sea.center);
    expect(w.ok, w.reason).toBe(true);
    const b = s.place(Kind.BATTERY, sea.center.add(new Vec2(-8, 30)));
    expect(b.ok, b.reason).toBe(true);
    // Palermo is a later place: add it to connect the park.
    const pal = Geo.PLACES.find((p) => p.name === "Palermo")!;
    const town = s._addPlace(pal);
    const line = s.linePreview(w.nodeId!, town.id, Config.LineSize.SMALL);
    expect(line.ok, line.reason).toBe(true);
  });
});
