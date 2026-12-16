// Every country map must pass these checks (countries/*.ts). One describe per
// country: `npx vitest run test/country_data.test.ts -t Österreich`.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { Geometry2D, Vec2 } from "../src/sim/vec2";

const K = Config.Kind;
/** Where land, places and border points must be: the board below the balance bar. */
const AREA = { x0: 300, x1: 968, y0: 92, y1: 704 };
const PRODUCERS = new Set<number>([K.COAL, K.NUCLEAR]);

function inArea(p: Vec2): boolean {
  return p.x >= AREA.x0 && p.x <= AREA.x1 && p.y >= AREA.y0 && p.y <= AREA.y1;
}

function distToPoly(p: Vec2, poly: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const q = Geometry2D.getClosestPointToSegment(p, poly[i], poly[(i + 1) % poly.length]);
    best = Math.min(best, q.distanceTo(p));
  }
  return best;
}

afterAll(() => Geo.setCountry("de"));

for (const c of COUNTRIES) {
  describe(c.name, () => {
    const use = (): void => {
      expect(Geo.setCountry(c.id)).toBe(true);
    };

    it("land fits the board below the balance bar", () => {
      use();
      for (const part of Geo.landParts()) for (const p of part) expect(inArea(p), `outline point ${p.x.toFixed(0)},${p.y.toFixed(0)}`).toBe(true);
      const xs = Geo.landParts().flat().map((p) => p.x);
      const ys = Geo.landParts().flat().map((p) => p.y);
      // Uses the board: at least 60 % of its width or height.
      const fill = Math.max((Math.max(...xs) - Math.min(...xs)) / (AREA.x1 - AREA.x0), (Math.max(...ys) - Math.min(...ys)) / (AREA.y1 - AREA.y0));
      expect(fill, "map too small").toBeGreaterThan(0.6);
    });

    it("places: on land, off the mountains, apart, in the area", () => {
      use();
      expect(c.places.length).toBeGreaterThanOrEqual(14);
      expect(c.places.length).toBeLessThanOrEqual(22);
      const pos = c.places.map((pl) => Geo.project(pl.lon, pl.lat));
      c.places.forEach((pl, i) => {
        expect(inArea(pos[i]), `${pl.name} in the area`).toBe(true);
        expect(Geo.isLand(pos[i]), `${pl.name} on land`).toBe(true);
        expect(Geo.mountainAt(pos[i]), `${pl.name} not in a mountain`).toBe("");
      });
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          expect(pos[i].distanceTo(pos[j]), `${c.places[i].name} – ${c.places[j].name}`).toBeGreaterThanOrEqual(46);
        }
      }
      expect(new Set(c.places.map((p) => p.name)).size).toBe(c.places.length);
    });

    it("tiers: a start with plants and towns, later tiers, demand like Germany", () => {
      const t0 = c.places.filter((p) => p.tier === 0);
      expect(t0.filter((p) => PRODUCERS.has(p.kind)).length).toBeGreaterThanOrEqual(1);
      expect(t0.filter((p) => p.kind === K.INDUSTRY || p.kind === K.HOUSING).length).toBeGreaterThanOrEqual(2);
      for (const t of [1, 2, 3]) expect(c.places.some((p) => p.tier === t), `tier ${t}`).toBe(true);
      for (const p of c.places) {
        if (p.kind === K.INDUSTRY || p.kind === K.HOUSING) expect(p.demand ?? 0, p.name).toBeGreaterThan(0);
        else expect([K.COAL, K.NUCLEAR]).toContain(p.kind);
      }
      const demand = c.places.reduce((a, p) => a + (p.demand ?? 0), 0);
      expect(demand).toBeGreaterThanOrEqual(36);
      expect(demand).toBeLessThanOrEqual(60);
      use();
      const regions = new Set(c.places.filter((p) => p.tier > 0).map((p) => Geo.region(p)));
      expect(regions.size, "later places in north, middle and south").toBe(3);
    });

    it("border points sit at the edge of the land, not in a mountain", () => {
      use();
      expect(c.borders.length).toBeGreaterThanOrEqual(2);
      const places = c.places.map((pl) => Geo.project(pl.lon, pl.lat));
      for (const b of c.borders) {
        const p = Geo.project(b.lon, b.lat);
        expect(inArea(p), `${b.name} in the area`).toBe(true);
        const edge = Math.min(...Geo.landParts().map((part) => distToPoly(p, part)));
        expect(edge, `${b.name} near the coast or border`).toBeLessThanOrEqual(30);
        expect(Geo.mountainAt(p), b.name).toBe("");
        for (let i = 0; i < places.length; i++) expect(p.distanceTo(places[i]), `${b.name} – ${c.places[i].name}`).toBeGreaterThanOrEqual(40);
      }
    });

    it("zones: wind and sun, offshore at sea", () => {
      use();
      const zs = Geo.zones();
      expect(zs.some((z) => z.kind === K.WIND)).toBe(true);
      expect(zs.some((z) => z.kind === K.SOLAR)).toBe(true);
      for (const z of zs) {
        expect(z.radius, z.name).toBeGreaterThanOrEqual(18);
        expect(z.radius, z.name).toBeLessThanOrEqual(80);
        if (z.offshore) expect(Geo.isLand(z.center), `${z.name} at sea`).toBe(false);
        else expect(Geo.isLand(z.center), `${z.name} on land`).toBe(true);
      }
    });

    it("a game starts: start lines route around the mountains, the day runs", () => {
      const s = new Sim();
      s.start(Config.Mode.TOKENS, 7, c.id);
      expect(s.country).toBe(c.id);
      expect(s.lines.size).toBe(c.startLines.length);
      for (const line of s.lines.values()) expect(Geo.pathBlockedBy(line.path), `start line ${line.id}`).toBe("");
      expect([...s.nodes.values()].filter((n) => n.kind === K.IMPORT).length).toBe(c.borders.length);
      // The start map covers the start hour: no red "fehlt" (and no dimmed board) before the first click.
      expect(s.nowUnserved, `missing at the start: ${[...s.nodes.values()].filter((n) => n.isConsumer() && n.servedRatio() < 0.99).map((n) => n.name).join(", ")}`).toBeLessThanOrEqual(0.05);
      for (let i = 0; i < 16 * 20 && s.state === "running"; i++) s.advance(Config.TICK_HOURS);
      expect(Number.isFinite(s.co2Used)).toBe(true);
    });
  });
}
