#!/usr/bin/env python3
"""Game Replay: a small app that runs on your own computer.

    python3 app.py            then open http://127.0.0.1:8765

You pick a past NBA game. The app then fetches that game's plays (ESPN) and past prices (Kalshi, public data), saves them in
games/ on your computer, and shows them in your browser. It uses no keys or accounts, and it cannot place real orders:
it only ever sends read requests to the two addresses below. Python 3.9 or newer, nothing to install.
"""
import argparse
import datetime as dt
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "web")
GAMES = os.path.join(HERE, "games")
DEMO = os.path.join(HERE, "demo")          # one game that comes with the app, so it can be tried without downloading
DECISIONS = os.path.join(HERE, "decisions")
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/"
KALSHI = "https://api.elections.kalshi.com/trade-api/v2"
TO_KALSHI = {"GS": "GSW", "NO": "NOP", "NY": "NYK", "SA": "SAS", "UTAH": "UTA", "WSH": "WAS"}   # ESPN code -> Kalshi code
# series, group shown on the page, the period it is settled on (0 = the whole game)
SERIES = [("KXNBAGAME", "winner", 0), ("KXNBASPREAD", "spread", 0), ("KXNBATOTAL", "total", 0),
          ("KXNBA1H", "half", 2), ("KXNBA1HSPREAD", "half", 2)]
for _q in (1, 2, 3, 4):
    SERIES += [("KXNBA%dQ" % _q, "quarter", _q), ("KXNBA%dQSPREAD" % _q, "quarter", _q)]
ARCHIVE_LINES = 12      # old games need one request per line, so take only the most traded lines of each type
GAP = 0.15              # seconds between Kalshi requests
FILES = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"), "/engine.js": ("engine.js", "text/javascript"),
         "/style.css": ("style.css", "text/css")}
_last = [0.0]
_lock = threading.Lock()


class Problem(Exception):
    """An error with a message meant for the person using the page."""


def fetch_json(url):
    for attempt in range(6):
        if url.startswith(KALSHI):
            with _lock:
                time.sleep(max(0.0, GAP - (time.time() - _last[0])))
                _last[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "game-replay", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {}
            if e.code != 429 and e.code < 500:
                raise Problem("The data site refused the request (error %d)." % e.code)
        except (urllib.error.URLError, OSError, ValueError):
            pass
        time.sleep(1.5 * (attempt + 1))
    raise Problem("Could not reach the data site. Check your internet connection and try again.")


def epoch(s):
    return int(dt.datetime.strptime(s[:19].rstrip("Z") + ("" if len(s) > 17 else ":00"), "%Y-%m-%dT%H:%M:%S")
               .replace(tzinfo=dt.timezone.utc).timestamp())


def us_date(utc_text):
    """Date of the game in the US. No NBA game tips off between midnight and 1 am New York time, so UTC-5 is always right."""
    return (dt.datetime.fromtimestamp(epoch(utc_text), dt.timezone.utc) - dt.timedelta(hours=5)).date()


def sides(comp):
    return {c["homeAway"]: c["team"] for c in comp["competitors"]}


def list_games(date=None, team=None, season=None):
    """Finished games only, and no scores, so the list does not give the result away."""
    if date:
        doc = fetch_json(ESPN + "scoreboard?limit=50&dates=" + date.replace("-", ""))
    else:
        doc = fetch_json(ESPN + "teams/%s/schedule?season=%s" % (team.lower(), season))
    out = []
    for e in doc.get("events") or []:
        comp = e["competitions"][0]
        state = (comp.get("status") or e.get("status") or {}).get("type") or {}
        s = sides(comp)
        if state.get("completed") and "home" in s and "away" in s:
            out.append({"id": str(e["id"]), "date": us_date(e["date"]).isoformat(),
                        "home": s["home"].get("displayName", ""), "away": s["away"].get("displayName", "")})
    return sorted(out, key=lambda g: g["date"], reverse=not date)


def cents(side):
    """Closing quote of one candle in cents. Recent and archived candles name the field differently."""
    v = (side or {}).get("close_dollars") or (side or {}).get("close")
    try:
        return round(float(v) * 100, 1)
    except (TypeError, ValueError):
        return None


def number(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def candle_rows(candles):
    rows = []
    for c in candles or []:
        b, a = cents(c.get("yes_bid")), cents(c.get("yes_ask"))
        b, a = (b if b and b > 0 else None), (a if a and a < 100 else None)
        if (b, a) != (None, None):
            rows.append([int(c["end_period_ts"]), b, a])
    return sorted(rows)


def load_markets(code, start, end):
    out = []
    for series, group, period in SERIES:
        q = urllib.parse.urlencode({"event_ticker": series + "-" + code, "limit": 200})
        ms = fetch_json(KALSHI + "/markets?" + q).get("markets") or []
        got = {}
        if ms:
            tick = [m["ticker"] for m in ms]
            for i in range(0, len(tick), 20):
                q = urllib.parse.urlencode({"market_tickers": ",".join(tick[i:i + 20]), "start_ts": start, "end_ts": end, "period_interval": 1})
                for m in fetch_json(KALSHI + "/markets/candlesticks?" + q).get("markets") or []:
                    got[m["market_ticker"]] = m.get("candlesticks")
        else:
            ms = fetch_json(KALSHI + "/historical/markets?" + q).get("markets") or []
            ms = sorted(ms, key=lambda m: -float(m.get("volume_fp") or 0))[:ARCHIVE_LINES]
            for m in ms:
                q = urllib.parse.urlencode({"start_ts": start, "end_ts": end, "period_interval": 1})
                got[m["ticker"]] = fetch_json(KALSHI + "/historical/markets/%s/candlesticks?%s" % (m["ticker"], q)).get("candlesticks")
        for m in ms:
            rows = candle_rows(got.get(m["ticker"]))
            if rows:
                out.append({"key": m["ticker"], "group": group, "period": period, "label": m.get("yes_sub_title") or m["ticker"],
                            "team": m["ticker"].rsplit("-", 1)[1][:3], "line": number(m.get("floor_strike")),
                            "result": m.get("result") if m.get("result") in ("yes", "no") else "", "px": rows})
    return out


def build_game(gid):
    doc = fetch_json(ESPN + "summary?event=" + gid)
    if not doc.get("plays"):
        raise Problem("ESPN has no play-by-play for this game.")
    comp = doc["header"]["competitions"][0]
    s = sides(comp)
    code = {k: TO_KALSHI.get(s[k]["abbreviation"], s[k]["abbreviation"]) for k in s}
    by_id = {str(s[k]["id"]): code[k] for k in s}
    plays, t = [], 0
    for p in doc["plays"]:
        if not p.get("wallclock"):
            continue
        t = max(t, epoch(p["wallclock"]))        # ESPN's times now and then step back; never let the replay do so
        plays.append({"t": t, "q": p["period"]["number"], "clk": p["clock"]["displayValue"], "a": p["awayScore"], "h": p["homeScore"],
                      "text": p.get("text") or "", "type": (p.get("type") or {}).get("text") or "",
                      "score": bool(p.get("scoringPlay")), "team": by_id.get(str((p.get("team") or {}).get("id")), "")})
    if len(plays) < 50:
        raise Problem("This game's play-by-play has no time stamps, so it cannot be replayed next to the prices.")
    day = us_date(comp["date"])
    markets = load_markets(day.strftime("%y%b%d").upper() + code["away"] + code["home"], plays[0]["t"] - 3600, plays[-1]["t"] + 600)
    return {"v": 1, "id": gid, "date": day.isoformat(), "home": s["home"]["displayName"], "away": s["away"]["displayName"],
            "kh": code["home"], "ka": code["away"], "plays": plays, "markets": markets}


def get_game(gid):
    path = os.path.join(GAMES, gid + ".json")
    for p in (path, os.path.join(DEMO, gid + ".json")):
        if os.path.exists(p):
            with open(p, encoding="utf-8") as fh:
                return json.load(fh)
    game = build_game(gid)
    if game["markets"]:                          # without prices, ask again next time instead of keeping the gap
        write_json(path, game)
    return game


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = "%s.%d.tmp" % (path, threading.get_ident())
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=1 if path.startswith(DECISIONS) else None)
    os.replace(tmp, path)


def saved_games(folder):
    out = []
    for n in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if re.fullmatch(r"\d+\.json", n):
            with open(os.path.join(folder, n), encoding="utf-8") as fh:
                g = json.load(fh)
            out.append({k: g[k] for k in ("id", "date", "home", "away")})
    return sorted(out, key=lambda g: g["date"], reverse=True)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, status, body, kind="application/json"):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        """Only this computer's own page may talk to the app, not other web sites open in the browser."""
        ok = {"%s:%d" % (h, self.server.server_port) for h in ("127.0.0.1", "localhost")}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in ok and (origin is None or origin in {"http://" + h for h in ok})

    def handle_safely(self, fn):
        if not self.local():
            return self.send(403, {"error": "Open the app at http://127.0.0.1:%d" % self.server.server_port})
        try:
            fn()
        except Problem as e:
            self.send(502, {"error": str(e)})
        except (KeyError, IndexError, TypeError, ValueError) as e:
            self.send(500, {"error": "This game's data has an unexpected shape (%s)." % type(e).__name__})

    def do_GET(self):
        self.handle_safely(self.get)

    def do_POST(self):
        self.handle_safely(self.post)

    def get(self):
        u = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        if u.path in FILES:
            name, kind = FILES[u.path]
            with open(os.path.join(WEB, name), "rb") as fh:
                return self.send(200, fh.read(), kind)
        if u.path == "/api/saved":
            return self.send(200, {"saved": saved_games(GAMES), "demo": saved_games(DEMO)})
        if u.path == "/api/games":
            if re.fullmatch(r"\d{4}-\d\d-\d\d", q.get("date", "")):
                return self.send(200, list_games(date=q["date"]))
            if re.fullmatch(r"[A-Za-z]{2,4}", q.get("team", "")) and re.fullmatch(r"20\d\d", q.get("season", "")):
                return self.send(200, list_games(team=q["team"], season=q["season"]))
            return self.send(400, {"error": "Pick a date, or a team and a season."})
        if u.path == "/api/game" and re.fullmatch(r"\d{6,12}", q.get("id", "")):
            return self.send(200, get_game(q["id"]))
        self.send(404, {"error": "Not found."})

    def post(self):
        size = int(self.headers.get("Content-Length") or 0)
        if self.path != "/api/decisions" or not (self.headers.get("Content-Type") or "").startswith("application/json") or size > 2000000:
            return self.send(400, {"error": "Not accepted."})
        d = json.loads(self.rfile.read(size))
        gid, run = str(d["game"]["id"]), str(d["run"])
        if not re.fullmatch(r"\d{6,12}", gid) or not re.fullmatch(r"\d{10,16}", run):
            return self.send(400, {"error": "Not accepted."})
        name = "%s_%s.json" % (gid, run)
        write_json(os.path.join(DECISIONS, name), d)
        self.send(200, {"saved": "decisions/" + name})


def main():
    ap = argparse.ArgumentParser(description="Replay past NBA games with their prices, on your own computer.")
    ap.add_argument("--port", type=int, default=8765)
    port = ap.parse_args().port
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print("Game Replay is running. Open http://127.0.0.1:%d in your browser. Press Ctrl-C to stop." % port, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
