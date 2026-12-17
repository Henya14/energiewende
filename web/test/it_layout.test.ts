// Play-test 4 (Italy): "Palermo together with the wind area and the solar area
// makes little sense, that is so much at once" and "Bari and Tarent: check the
// cities against the highlighted producer zones again, everything overlaps".
// Rule for Italy: no city sits inside a wind or solar zone. Its centre stays at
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

describe("Italy: cities keep out of the zones", () => {
  it("every place is outside every zone disc", () => {
    Geo.withCountry("it", () => {
      const bad: string[] = [];
      for (const p of Geo.PLACES) {
        const pos = Geo.project(p.lon, p.lat);
        for (const z of Geo.zones()) {
          const d = pos.distanceTo(z.center);
          if (d < z.radius + CLEAR) bad.push(`${p.name} is ${d.toFixed(0)} px from ${z.name} (needs ${(z.radius + CLEAR).toFixed(0)})`);
        }
      }
      expect(bad).toEqual([]);
    });
  });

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
