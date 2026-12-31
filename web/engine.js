"use strict";
/* The replay's rules, with no page code, so they can be tested on their own (tests/test_engine.js).
   Prices come in one-minute steps. A practice order is filled at the NEXT minute's price, never at the one on screen:
   otherwise you could see a basket and still buy at the price from before it. No fees are taken off. */
const Engine = (() => {
  // Rules of thumb for the coaching notes. They are common sense, not proven trading rules.
  const RULE = { early: 24, longShot: 10, nearSure: 92, run: 7, runSeconds: 150, busyTrades: 3, busySeconds: 300 };
  const last = (a, t, key) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (key(a[m]) <= t) lo = m + 1; else hi = m; } return lo - 1; };

  function prepare(game) {
    game.end = game.plays[game.plays.length - 1].t;
    game.start = game.plays[0].t;
    for (const m of game.markets) {
      const p = game.plays.filter(x => m.period === 0 || x.q <= m.period);
      m.end = p.length ? p[p.length - 1].t : game.end;
    }
    game.byKey = Object.fromEntries(game.markets.map(m => [m.key, m]));
    return game;
  }
  const fresh = game => ({ run: String(Date.now()), t: game.start, lots: [], notes: [], done: false });
  const playAt = (g, t) => last(g.plays, t, p => p.t);
  const quote = (m, t) => { const i = last(m.px, Math.min(t, m.end), r => r[0]); return i < 0 ? null : m.px[i]; };
  const round = x => Math.round(x * 10) / 10;
  // what it costs to buy, and what you get when you sell, one contract that pays 100 cents if you are right
  const buyPx = (q, side) => !q ? null : side === "yes" ? q[2] : q[1] == null ? null : round(100 - q[1]);
  const sellPx = (q, side) => !q ? null : side === "yes" ? q[1] : q[2] == null ? null : round(100 - q[2]);

  function moment(g, t) {
    const i = playAt(g, t), p = i < 0 ? { q: 1, clk: "12:00", a: 0, h: 0 } : g.plays[i];
    return { q: p.q, clk: p.clk, a: p.a, h: p.h, i };
  }
  const period = q => q <= 4 ? "Q" + q : "OT" + (q > 5 ? q - 4 : "");
  function minutesLeft(m) {
    const c = String(m.clk).split(":"), s = c.length > 1 ? +c[0] * 60 + +c[1] : +c[0] || 0;
    return (s + Math.max(0, 4 - m.q) * 720) / 60;
  }
  // points scored without an answer: [team, points] at time t, counted over the last RULE.runSeconds of real time
  function runNow(g, t) {
    let team = null, pts = 0;
    for (let i = playAt(g, t); i > 0; i--) {
      const p = g.plays[i], b = g.plays[i - 1], dh = p.h - b.h, da = p.a - b.a;
      if (t - p.t > RULE.runSeconds) break;
      if (!dh && !da) continue;
      const s = dh > 0 ? g.kh : g.ka;
      if (team && s !== team) break;
      team = s; pts += Math.max(dh, da);
    }
    return [team, pts];
  }
  function backs(g, m, side) {
    if (m.group === "total" || (m.team !== g.kh && m.team !== g.ka)) return null;
    return side === "yes" ? m.team : m.team === g.kh ? g.ka : g.kh;
  }
  function flags(g, S, lot, price) {
    const m = g.byKey[lot.key], out = [], [rt, rp] = runNow(g, lot.t);
    if (m.period === 0 && minutesLeft(moment(g, lot.t)) > RULE.early) out.push("early_big_swings");
    if (price != null && price <= RULE.longShot) out.push("almost_impossible");
    if (price != null && price >= RULE.nearSure) out.push("little_left_to_gain");
    if (rt && rp >= RULE.run && backs(g, m, lot.side) === rt) out.push("chasing_a_run");
    if (S.lots.filter(x => x !== lot && lot.t - x.t <= RULE.busySeconds).length >= RULE.busyTrades - 1) out.push("many_trades_quickly");
    const worse = S.lots.some(x => x !== lot && x.status === "open" && x.key === lot.key && x.side === lot.side && price != null && price < x.paid);
    if (worse) out.push("adding_to_a_loser");
    if (!lot.why) out.push("no_reason_given");
    return out;
  }

  function buy(g, S, o) {
    const m = g.byKey[o.key];
    if (!m) return "Pick a market first.";
    if (S.done || S.t >= m.end) return "This market is already finished.";
    if (!(o.qty >= 1 && o.qty <= 100000) || o.qty % 1) return "Enter a whole number of contracts.";
    for (const k of ["max", "goal"]) if (o[k] != null && !(o[k] > 0 && o[k] < 100)) return "Prices must be between 1 and 99 cents.";
    const lot = { n: S.lots.length + 1, key: o.key, side: o.side, qty: o.qty, max: o.max ?? null, goal: o.goal ?? null, why: (o.why || "").trim(),
                  t: S.t, status: "waiting", paid: null, got: null, ask: null };
    lot.flags = flags(g, S, lot, buyPx(quote(m, S.t), o.side));
    S.lots.push(lot);
    return null;
  }
  function sell(S, n) { const x = S.lots.find(l => l.n === n); if (x && x.status === "open") x.ask = S.t; }
  function cancel(S, n) { const x = S.lots.find(l => l.n === n); if (x && x.status === "waiting") x.status = "cancelled"; }

  function advance(g, S, to) {
    if (S.done) return;
    const from = S.t; to = Math.max(from, Math.min(to, g.end));
    for (const x of S.lots) {
      const m = g.byKey[x.key];
      if (x.status !== "waiting" && x.status !== "open") continue;
      for (let i = last(m.px, from, r => r[0]) + 1; i < m.px.length && m.px[i][0] <= Math.min(to, m.end); i++) {
        const q = m.px[i], b = buyPx(q, x.side), s = sellPx(q, x.side);
        if (x.status === "waiting" && q[0] > x.t && b != null && (x.max == null || b <= x.max)) { x.status = "open"; x.paid = b; x.tIn = q[0]; }
        else if (x.status === "open" && s != null && ((x.ask != null && q[0] > x.ask) || (x.goal != null && s >= x.goal))) {
          x.status = "sold"; x.got = x.ask != null && q[0] > x.ask ? s : x.goal; x.tOut = q[0]; break;
        }
      }
      if (to >= m.end) {
        if (x.status === "waiting") x.status = "not filled";
        if (x.status === "open") {
          if (m.result) { x.status = "finished"; x.got = (m.result === x.side) ? 100 : 0; } else x.status = "no result";
          x.tOut = m.end;
        }
      }
    }
    S.t = to;
    if (to >= g.end) S.done = true;
  }
  const value = (g, S, x) => x.got != null ? x.got : x.status === "open" ? sellPx(quote(g.byKey[x.key], S.t), x.side) : null;
  function result(g, S, x) { const v = value(g, S, x); return x.paid == null || v == null ? null : (v - x.paid) * x.qty / 100; }
  const total = (g, S) => S.lots.reduce((a, x) => a + (result(g, S, x) || 0), 0);

  function nextTime(g, S, what) {
    const now = moment(g, S.t);
    for (let i = playAt(g, S.t) + 1; i < g.plays.length; i++) {
      const p = g.plays[i];
      if (what === "play" ? p.type !== "Substitution" : what === "score" ? p.score : p.q > now.q) return p.t;
    }
    return g.end;
  }
  const when = (g, t) => { const m = moment(g, t); return `${period(m.q)} ${m.clk}, ${g.ka} ${m.a} - ${g.kh} ${m.h}`; };
  const name = (g, m) => (m.group === "quarter" ? `Q${m.period}: ` : m.group === "half" ? "First half: " : "") + m.label + (m.team === g.kh || m.team === g.ka ? (m.line == null ? " wins" : "") : "");

  function report(g, S) {
    const e = moment(g, S.t);
    return {
      app: "game-replay", version: 1, run: S.run,
      game: { id: g.id, date: g.date, away: g.away, home: g.home, finished: S.done, score_at_end: `${g.ka} ${e.a} - ${g.kh} ${e.h}` },
      practice_only: true,
      trades: S.lots.map(x => ({ n: x.n, when: when(g, x.t), market: name(g, g.byKey[x.key]), bet: x.side === "yes" ? "it happens" : "it does not happen",
        contracts: x.qty, reason: x.why, status: x.status, paid_cents: x.paid, got_cents: x.got,
        closed_when: x.tOut ? when(g, x.tOut) : null, result_dollars: result(g, S, x) == null ? null : +result(g, S, x).toFixed(2), flags: x.flags })),
      decided_not_to_trade: S.notes.map(n => ({ when: when(g, n.t), reason: n.why })),
      total_dollars: +total(g, S).toFixed(2)
    };
  }
  return { RULE, prepare, fresh, playAt, quote, buyPx, sellPx, moment, period, minutesLeft, runNow, buy, sell, cancel, advance, value, result, total, nextTime, when, name, report };
})();
if (typeof module !== "undefined") module.exports = Engine;
