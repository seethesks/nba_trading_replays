"""A small invented game in the shape ESPN and Kalshi use, so the tests need no internet and no real game."""
import datetime as dt

START = 1767225600      # 2026-01-01 00:00 UTC, so the US date is 2025-12-31


def iso(t):
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def summary():
    plays, a, h = [], 0, 0
    for q in range(1, 5):
        for i in range(24):
            home = (i + q) % 3 != 0
            h, a = (h + 2, a) if home else (h, a + 2)
            plays.append({"period": {"number": q}, "clock": {"displayValue": "%d:%02d" % ((690 - 30 * i) // 60, (690 - 30 * i) % 60)},
                          "awayScore": a, "homeScore": h, "text": "Player %d makes a shot <b>" % i, "type": {"text": "Jump Shot"},
                          "scoringPlay": True, "team": {"id": "1" if home else "2"}, "wallclock": iso(START + (q - 1) * 1800 + i * 60)})
    plays[5]["wallclock"] = iso(START)       # a time stamp that steps back
    return {"plays": plays, "header": {"competitions": [{"date": iso(START)[:16] + "Z", "competitors": [
        {"homeAway": "home", "team": {"id": "1", "abbreviation": "UTAH", "displayName": "Utah Jazz"}},
        {"homeAway": "away", "team": {"id": "2", "abbreviation": "GS", "displayName": "Golden State Warriors"}}]}]}}


def candles(archive):
    k = "close" if archive else "close_dollars"
    return [{"end_period_ts": START + 60 * i, "yes_bid": {k: "%.4f" % (0.40 + 0.002 * i)}, "yes_ask": {k: "%.4f" % (0.42 + 0.002 * i)}} for i in range(-30, 130)]


def fetch(archive=False, seen=None):
    def go(url):
        if seen is not None:
            seen.append(url)
        if "summary?event=" in url:
            return summary()
        if "candlesticks" in url:
            if archive:
                return {"candlesticks": candles(True)}
            return {"markets": [{"market_ticker": "KXNBAGAME-25DEC31GSWUTA-UTA", "candlesticks": candles(False)}]}
        if "event_ticker=KXNBAGAME-25DEC31GSWUTA" in url and ("/historical/" in url) == archive:
            return {"markets": [{"ticker": "KXNBAGAME-25DEC31GSWUTA-UTA", "yes_sub_title": "Utah", "result": "yes", "volume_fp": "10"}]}
        return {"markets": []}
    return go
