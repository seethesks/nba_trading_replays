// node tests/test_engine.js      (only needed if you change web/engine.js)
const assert = require("assert"), E = require("../web/engine.js");
const px = (from, rows) => rows.map((r, i) => [from + 60 * i, r[0], r[1]]);
function game() {
  const plays = []; let h = 0, a = 0;
  for (let q = 1; q <= 4; q++) for (let i = 0; i < 12; i++) {
    if (q === 1 && i > 0 && i < 5) h += 2; else if (i % 2) a += 2; else h += 2;
    plays.push({ t: 1000 + ((q - 1) * 12 + i) * 60, q, clk: `${11 - i}:30`, a, h, text: "", type: "Shot", score: true, team: "" });
  }
  const m = (key, group, period, team, result, rows) => ({ key, group, period, team, label: key, line: null, result, px: px(1000, rows) });
  return E.prepare({ id: "1", date: "2026-01-01", home: "H", away: "A", kh: "HHH", ka: "AAA", plays, markets: [
    m("win", "winner", 0, "HHH", "yes", Array.from({ length: 60 }, (_, i) => [40 + i, 42 + i]).map(r => r[1] < 100 ? r : [98, 99])),
    m("q1", "quarter", 1, "AAA", "no", Array(60).fill([5, 7]))] });
}
let g = game(), S = E.fresh(g);
// an order never gets the price on screen, only the next minute's
assert.equal(E.buy(g, S, { key: "win", side: "yes", qty: 10, why: "x" }), null);
assert.equal(S.lots[0].status, "waiting"); E.advance(g, S, 1059); assert.equal(S.lots[0].status, "waiting");
E.advance(g, S, 1060); assert.deepEqual([S.lots[0].status, S.lots[0].paid], ["open", 43]);
// selling: also the next minute, at the lower (sell) price
E.advance(g, S, 1300); E.sell(S, 1); E.advance(g, S, 1360); assert.deepEqual([S.lots[0].status, S.lots[0].got], ["sold", 46]);
assert.equal(E.total(g, S).toFixed(2), "0.30");
// No costs 100 minus the Yes sell price; a limit waits; a goal sells at the goal
assert.equal(E.buyPx([0, 40, 42], "no"), 60); assert.equal(E.sellPx([0, 40, 42], "no"), 58);
E.buy(g, S, { key: "win", side: "no", qty: 1, max: 45, why: "x" }); E.buy(g, S, { key: "win", side: "yes", qty: 1, goal: 60, why: "x" });
E.advance(g, S, 1000 + 60 * 14); assert.equal(S.lots[1].status, "waiting"); assert.equal(S.lots[2].status, "open");
E.advance(g, S, 1000 + 60 * 25); assert.deepEqual([S.lots[1].status, S.lots[1].paid, S.lots[2].status, S.lots[2].got], ["open", 45, "sold", 60]);
// quarter markets finish with the quarter and cannot be traded after it
assert.equal(g.byKey.q1.end, 1000 + 11 * 60); assert.match(E.buy(g, S, { key: "q1", side: "yes", qty: 1 }), /finished/);
E.advance(g, S, g.end); assert.equal(S.done, true); assert.deepEqual([S.lots[1].status, S.lots[1].got], ["finished", 0]);
// one big step gives the same answer as many small ones
const play = step => { const G = game(), s = E.fresh(G); E.buy(G, s, { key: "q1", side: "yes", qty: 5, why: "" }); E.buy(G, s, { key: "win", side: "yes", qty: 5, goal: 70, why: "" }); while (!s.done) E.advance(G, s, s.t + step); return JSON.stringify(E.report(G, s).trades); };
assert.equal(play(1), play(100000));
// hints
g = game(); S = E.fresh(g); E.advance(g, S, 1000 + 60 * 4);
assert.deepEqual(E.runNow(g, S.t), ["HHH", 6]); E.buy(g, S, { key: "q1", side: "yes", qty: 1, why: "" });
assert.deepEqual(S.lots[0].flags, ["almost_impossible", "no_reason_given"]);
E.buy(g, S, { key: "win", side: "yes", qty: 1, why: "a" }); assert.deepEqual(S.lots[1].flags, ["early_big_swings"]);
E.buy(g, S, { key: "win", side: "yes", qty: 1, why: "a" }); assert.ok(S.lots[2].flags.includes("many_trades_quickly"));
for (const bad of [0, -1, 1.5, NaN]) assert.ok(E.buy(g, S, { key: "win", side: "yes", qty: bad }));
assert.equal(E.moment(g, 0).a, 0); assert.equal(E.period(6), "OT2");
console.log("engine tests passed");
