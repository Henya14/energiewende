// What must hold for the people-like bots (test/bot_human.ts) in every country.
// The strong bot of roadmap_r9 copes with almost anything: with Denmark's dark
// lull at +90 % demand instead of +5 % it stayed green, while the hunter fell
// from 41 % to 13 % of games with 95 points. Hence these limits.
//
// Shares of games. Measured 2026-12-21 over 64 games per country and style
// (lowest and highest country in brackets); the limits leave room for the luck
// of 32 games. Goals behind them: Henrik, 2026-12-20/21 (AGENTS.md).
const won = (g) => g.won;
export const LIMITS = [
  { what: "careful players win", style: "careful", test: won, min: 0.75 }, // [86-100 %]
  { what: "the Sven bot wins", style: "sven", test: won, min: 0.4 }, // [59-94 %]
  { what: "the hunter for 100 points wins", style: "hunter", test: won, min: 0.62 }, // [80-100 %]
  { what: "the hunter gets 95 points or more", style: "hunter", test: (g) => g.won && g.score >= 95, min: 0.2, max: 0.85 }, // [38-61 %]
  { what: "newcomers win level 1", style: "beginner", test: won, min: 0.75, only: ["de"] }, // [92 %]
  // France has no old coal, so playing it safe costs nothing there.
  { what: "careful play earns three stars", style: "careful", test: (g) => g.stars === 3, max: 0, except: ["fr"] }, // [0 %]
];

/** Every broken limit as a sentence; empty when all hold. */
export function brokenLimits(measured) {
  const broken = [];
  for (const { country, styles } of measured.rows) {
    for (const l of LIMITS) {
      if ((l.only && !l.only.includes(country)) || l.except?.includes(country)) continue;
      const games = styles[l.style];
      const n = games.filter(l.test).length;
      const share = n / games.length;
      const said = `${country}: ${l.what} in ${n} of ${games.length} games`;
      if (l.min !== undefined && share < l.min) broken.push(`${said}, should be at least ${Math.ceil(l.min * games.length)}`);
      if (l.max !== undefined && share > l.max) broken.push(`${said}, should be at most ${Math.floor(l.max * games.length)}`);
    }
  }
  return broken;
}
