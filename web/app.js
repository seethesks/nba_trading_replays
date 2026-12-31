"use strict";
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const TEAMS = { atl: "Atlanta Hawks", bos: "Boston Celtics", bkn: "Brooklyn Nets", cha: "Charlotte Hornets", chi: "Chicago Bulls", cle: "Cleveland Cavaliers",
  dal: "Dallas Mavericks", den: "Denver Nuggets", det: "Detroit Pistons", gs: "Golden State Warriors", hou: "Houston Rockets", ind: "Indiana Pacers",
  lac: "LA Clippers", lal: "Los Angeles Lakers", mem: "Memphis Grizzlies", mia: "Miami Heat", mil: "Milwaukee Bucks", min: "Minnesota Timberwolves",
  no: "New Orleans Pelicans", ny: "New York Knicks", okc: "Oklahoma City Thunder", orl: "Orlando Magic", phi: "Philadelphia 76ers", phx: "Phoenix Suns",
  por: "Portland Trail Blazers", sac: "Sacramento Kings", sa: "San Antonio Spurs", tor: "Toronto Raptors", utah: "Utah Jazz", wsh: "Washington Wizards" };
const TABS = [["winner", "Who wins"], ["spread", "Win by"], ["total", "Total points"], ["quarter", "This quarter"], ["half", "First half"]];
let G = null, S = null, tab = "winner", sel = null, timer = null;
const cents = v => v == null ? "–" : (Math.round(v * 10) / 10) + "¢";
const money = v => (v < 0 ? "-$" : "+$") + Math.abs(v).toFixed(2);
const niceDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

async function api(path, body) {
  let r;
  try { r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (e) { throw new Error("The app is not running. Start it again with: python3 app.py"); }
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || "Something went wrong.");
  return d;
}

/* ---- finding a game ---- */
function listInto(ul, games) {
  ul.replaceChildren(...games.map(g => {
    const li = el("li"), b = el("button", "Replay");
    b.setAttribute("aria-label", `Replay ${g.away} at ${g.home}, ${niceDate(g.date)}`);
    b.onclick = () => openGame(g);
    li.append(el("span", `${niceDate(g.date)}: ${g.away} at ${g.home}`), b);
    return li;
  }));
}
async function find(query) {
  $("findMsg").textContent = "Looking..."; $("games").replaceChildren();
  try {
    const games = await api("api/games?" + new URLSearchParams(query));
    $("findMsg").textContent = games.length ? `${games.length} finished ${games.length === 1 ? "game" : "games"}. Scores are hidden.` : "No finished games found.";
    listInto($("games"), games);
  } catch (e) { $("findMsg").textContent = e.message; }
}
async function showFind() {
  stop(); G = null; $("find").hidden = false; $("replay").hidden = true;
  try { const s = await api("api/saved"); $("savedBox").hidden = !s.saved.length; listInto($("saved"), s.saved); $("demoBox").hidden = !s.demo.length; listInto($("demo"), s.demo); } catch (e) { $("findMsg").textContent = e.message; }
}
async function openGame(g) {
  const buttons = document.querySelectorAll(".games button"); buttons.forEach(b => b.disabled = true);
  $("findMsg").textContent = `Getting ${g.away} at ${g.home}. The first time can take a minute...`;
  try {
    const d = Engine.prepare(await api("api/game?id=" + g.id));
    G = d; tab = "winner"; sel = null;
    S = restore() || Engine.fresh(G);
    $("find").hidden = true; $("replay").hidden = false; $("findMsg").textContent = "";
    document.title = `${G.away} at ${G.home} - Game Replay`;
    $("an").textContent = G.away; $("hn").textContent = G.home;
    $("msg").textContent = G.markets.length ? "" : "No prices were found for this game, so you can only watch it.";
    render(); window.scrollTo(0, 0);
  } catch (e) { $("findMsg").textContent = e.message; }
  buttons.forEach(b => b.disabled = false);
}
const KEY = () => "game_replay_" + G.id;
function restore() { try { const s = JSON.parse(localStorage.getItem(KEY())); return s && s.lots && s.t ? s : null; } catch (e) { return null; } }
function keep() { try { localStorage.setItem(KEY(), JSON.stringify(S)); } catch (e) { /* private window: the game still works */ } }

/* ---- replay ---- */
function go(to) { if (G.markets.length) $("msg").textContent = ""; Engine.advance(G, S, to); if (S.done) stop(); keep(); render(); }
function stop() { clearInterval(timer); timer = null; $("play").textContent = "Play"; }
function lines() {
  const q = Engine.moment(G, S.t).q;
  let ms = G.markets.filter(m => m.group === tab && S.t < m.end && (m.group !== "quarter" || m.period === Math.min(q, 4)));
  if (!$("all").checked && tab !== "winner") ms = ms.filter(m => { const x = Engine.quote(m, S.t); return x && x[1] != null && x[2] != null && (x[1] + x[2]) / 2 >= 8 && (x[1] + x[2]) / 2 <= 92; });
  return ms.sort((a, b) => a.team.localeCompare(b.team) * (tab === "total" ? 0 : 1) || (a.line ?? -1) - (b.line ?? -1));
}
function render() {
  const m = Engine.moment(G, S.t);
  $("as").textContent = m.a; $("hs").textContent = m.h; $("clk").textContent = m.clk; $("per").textContent = S.done ? "Final" : Engine.period(m.q);
  $("tabs").replaceChildren(...TABS.map(([k, label]) => {
    const b = el("button", label); b.setAttribute("aria-pressed", k === tab); b.onclick = () => { tab = k; render(); }; return b;
  }));
  const ms = lines();
  $("mk").tBodies[0].replaceChildren(...(ms.length ? ms.map(x => {
    const tr = el("tr"), q = Engine.quote(x, S.t); tr.append(el("td", Engine.name(G, x)));
    for (const side of ["yes", "no"]) {
      const td = el("td", null, "num"), v = Engine.buyPx(q, side), b = el("button", cents(v), "px");
      b.disabled = v == null || S.done; b.setAttribute("aria-pressed", !!sel && sel.key === x.key && sel.side === side);
      b.setAttribute("aria-label", `Buy ${side === "yes" ? "Yes" : "No"}: ${Engine.name(G, x)}, ${cents(v)}`);
      b.onclick = () => { sel = { key: x.key, side }; render(); }; td.append(b); tr.append(td);
    }
    return tr;
  }) : [(() => { const tr = el("tr"), td = el("td", "No open lines here right now.", "note"); td.colSpan = 3; tr.append(td); return tr; })()]));
  if (sel && S.t >= G.byKey[sel.key].end) sel = null;
  $("pick").textContent = sel ? `${sel.side === "yes" ? "Yes" : "No"}: ${Engine.name(G, G.byKey[sel.key])}, now ${cents(Engine.buyPx(Engine.quote(G.byKey[sel.key], S.t), sel.side))}` : "Choose a price in the table.";
  $("buy").disabled = !sel || S.done; $("pass").disabled = S.done;
  document.querySelectorAll(".controls button").forEach(b => b.disabled = S.done);
  chart(); positions(); feed(); ending();
}
function chart() {
  const m = sel ? G.byKey[sel.key] : G.markets.find(x => x.group === "winner" && x.team === G.kh);
  $("chart").replaceChildren(); $("ct").textContent = "";
  if (!m) return;
  const pts = m.px.filter(r => r[0] <= S.t && r[1] != null && r[2] != null).map(r => [r[0], (r[1] + r[2]) / 2]);
  if (pts.length < 2) return;
  $("ct").textContent = `Price so far: ${Engine.name(G, m)}`;
  const W = 560, H = 170, L = 34, R = 46, t0 = pts[0][0], t1 = Math.max(S.t, t0 + 60), X = t => L + (t - t0) / (t1 - t0) * (W - L - R), Y = v => 10 + (100 - v) / 100 * (H - 30);
  const ns = "http://www.w3.org/2000/svg", mk = (n, a, text) => { const e = document.createElementNS(ns, n); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };
  const svg = mk("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Price now ${cents(pts[pts.length - 1][1])}` });
  for (const v of [0, 50, 100]) svg.append(mk("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "var(--line)" }), mk("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, v));
  if (G.start > t0) svg.append(mk("line", { x1: X(G.start), x2: X(G.start), y1: Y(100), y2: Y(0), stroke: "var(--line)" }), mk("text", { x: X(G.start) + 4, y: H - 4 }, "Tip-off"));
  svg.append(mk("polyline", { points: pts.map(p => X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" "), fill: "none", stroke: "var(--blue)", "stroke-width": 2, "stroke-linejoin": "round" }));
  const end = pts[pts.length - 1], dot = mk("circle", { cx: X(end[0]), cy: Y(end[1]), r: 4, fill: "var(--blue)" }), lab = mk("text", { x: X(end[0]) + 8, y: Y(end[1]) + 4 }, cents(end[1]));
  svg.append(dot, lab);
  const tip = mk("text", { x: L, y: H - 4 }); svg.append(tip);
  const show = p => { dot.setAttribute("cx", X(p[0])); dot.setAttribute("cy", Y(p[1])); };
  svg.onpointermove = e => {
    const b = svg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W, p = pts.reduce((a, q) => Math.abs(X(q[0]) - x) < Math.abs(X(a[0]) - x) ? q : a);
    show(p); tip.setAttribute("x", W - R); tip.setAttribute("text-anchor", "end"); tip.textContent = `${p[0] < G.start ? "Before the game" : Engine.when(G, p[0])}: ${cents(p[1])}`;
  };
  svg.onpointerleave = () => { show(end); tip.textContent = ""; };
  $("chart").append(svg);
}
function positions() {
  const t = Engine.total(G, S); $("tot").textContent = S.lots.length ? money(t) : ""; $("tot").className = t < 0 ? "down" : "up";
  $("pos").tBodies[0].replaceChildren(...S.lots.slice().reverse().map(x => {
    const tr = el("tr"), r = Engine.result(G, S, x), v = Engine.value(G, S, x);
    tr.append(el("td", `${x.qty} ${x.side === "yes" ? "Yes" : "No"}: ${Engine.name(G, G.byKey[x.key])}`));
    tr.append(el("td", x.paid == null ? x.status : `paid ${cents(x.paid)}, ${x.got != null ? "got" : "now"} ${cents(v)}${x.status === "open" && x.ask != null ? ", selling" : ""}`, "note"));
    tr.append(el("td", r == null ? "" : money(r), "num " + (r < 0 ? "down" : "up")));
    const td = el("td", null, "num");
    if ((x.status === "open" && x.ask == null) || x.status === "waiting") {
      const b = el("button", x.status === "open" ? "Sell" : "Cancel"); b.disabled = S.done;
      b.onclick = () => { (x.status === "open" ? Engine.sell : Engine.cancel)(S, x.n); keep(); render(); }; td.append(b);
    }
    tr.append(td); return tr;
  }));
}
function feed() {
  const i = Engine.playAt(G, S.t), list = G.plays.slice(0, i + 1).filter(p => p.type !== "Substitution").slice(-60).reverse();
  $("feed").replaceChildren(...list.map(p => el("li", `${Engine.period(p.q)} ${p.clk} · ${G.ka} ${p.a} - ${G.kh} ${p.h} · ${p.text}`, p.score ? "score" : "")));
  const log = S.lots.map(x => [x.t, `Bought ${x.side === "yes" ? "Yes" : "No"}: ${Engine.name(G, G.byKey[x.key])}`, x.why]).concat(S.notes.map(n => [n.t, "No trade", n.why])).sort((a, b) => b[0] - a[0]);
  $("log").replaceChildren(...log.map(([t, what, why]) => el("li", `${Engine.when(G, t)} · ${what}${why ? " · " + why : ""}`)));
}
function ending() {
  $("end").hidden = !S.done; if (!S.done) return;
  const m = Engine.moment(G, G.end), t = Engine.total(G, S), won = m.h > m.a ? G.home : G.away;
  $("end").replaceChildren(el("h2", `${won} won, ${Math.max(m.h, m.a)} to ${Math.min(m.h, m.a)}`),
    el("p", S.lots.length ? `Your practice result: ${money(t)}, before fees. One game is mostly luck, so look at how you decided, not only at the result.` : "You made no trades in this game."));
}
async function save() {
  try { const r = await api("api/decisions", Engine.report(G, S)); $("saveMsg").textContent = `Saved as ${r.saved}. Open this folder in Claude Code and type /game-coach`; }
  catch (e) { $("saveMsg").textContent = e.message; }
}
async function copy() {
  const text = "Please coach me on these practice trades from a past basketball game. I am a beginner and not good at maths. Use plain words and no numbers. "
    + "Give me one thing I did well and at most three simple, general habits to work on, such as waiting when it is too early or skipping bets that are almost impossible. "
    + "The flags are simple hints from the app. Judge how I decided, not whether I won. Do not tell me what to bet on.\n\n" + JSON.stringify(Engine.report(G, S), null, 1);
  try { await navigator.clipboard.writeText(text); $("saveMsg").textContent = "Copied. Paste it into any chat with Claude."; }
  catch (e) { $("saveMsg").textContent = "Your browser blocked copying. Use Save for Claude instead."; }
}

/* ---- buttons ---- */
$("team").append(...Object.entries(TEAMS).map(([k, v]) => { const o = el("option", v); o.value = k; return o; }));
{ const now = new Date(), y = now.getFullYear() + (now.getMonth() >= 9 ? 1 : 0); for (const s of [y, y - 1]) { const o = el("option", `${s - 1}-${String(s).slice(2)}`); o.value = s; $("season").append(o); } }
$("byTeam").onsubmit = e => { e.preventDefault(); find({ team: $("team").value, season: $("season").value }); };
$("byDate").onsubmit = e => { e.preventDefault(); find({ date: $("date").value }); };
$("home").onclick = showFind;
$("play").onclick = () => {
  if (timer) return stop();
  $("play").textContent = "Pause"; timer = setInterval(() => go(S.t + $("speed").value * 0.5), 500);
};
document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { stop(); go(b.dataset.go === "min" ? S.t + 60 : Engine.nextTime(G, S, b.dataset.go)); });
$("all").onchange = () => render();
$("order").onsubmit = e => {
  e.preventDefault(); if (!sel) return;
  const n = id => $(id).value === "" ? null : +$(id).value, bad = Engine.buy(G, S, { ...sel, qty: +$("qty").value, max: n("max"), goal: n("goal"), why: $("why").value });
  $("msg").textContent = bad || "Order placed. It is filled at the next minute's price."; if (!bad) { $("why").value = ""; $("max").value = ""; $("goal").value = ""; }
  keep(); render();
};
$("pass").onclick = () => { S.notes.push({ t: S.t, why: $("why").value.trim() }); $("why").value = ""; $("msg").textContent = "Noted: no trade."; keep(); render(); };
$("save").onclick = save; $("copy").onclick = copy;
$("again").onclick = () => { if (confirm("Start this game again? Your decisions on this page are cleared. Files you saved are kept.")) { stop(); S = Engine.fresh(G); sel = null; keep(); render(); } };
showFind();
