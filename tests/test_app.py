"""python3 -m unittest discover tests      (no internet needed)"""
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.dirname(HERE), HERE]
import app  # noqa: E402
import made_up_game as M  # noqa: E402


class Build(unittest.TestCase):
    def setUp(self):
        self.real = app.fetch_json

    def tearDown(self):
        app.fetch_json = self.real

    def test_recent_and_archived_games_look_the_same(self):
        got = []
        for archive in (False, True):
            app.fetch_json = M.fetch(archive)
            got.append(app.build_game("401000001"))
        self.assertEqual(got[0], got[1])
        g = got[0]
        self.assertEqual((g["date"], g["ka"], g["kh"], len(g["markets"])), ("2025-12-31", "GSW", "UTA", 1))
        self.assertEqual(g["markets"][0]["px"][30], [M.START, 40.0, 42.0])

    def test_time_never_steps_back(self):
        app.fetch_json = M.fetch()
        t = [p["t"] for p in app.build_game("401000001")["plays"]]
        self.assertEqual(t, sorted(t))

    def test_empty_quotes_are_left_out(self):
        self.assertEqual(app.candle_rows([{"end_period_ts": 1, "yes_bid": {"close": "0.0000"}, "yes_ask": {"close": "1.0000"}},
                                          {"end_period_ts": 2, "yes_bid": {"close": "0.0000"}, "yes_ask": {"close": "0.0300"}}]), [[2, None, 3.0]])


class Server(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = app.fetch_json, app.GAMES, app.DECISIONS, app.DEMO
        app.DEMO = os.path.join(self.tmp.name, "demo")
        self.seen = []
        app.fetch_json, app.GAMES, app.DECISIONS = M.fetch(seen=self.seen), os.path.join(self.tmp.name, "games"), os.path.join(self.tmp.name, "decisions")
        self.srv = app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        app.fetch_json, app.GAMES, app.DECISIONS, app.DEMO = self.old
        self.tmp.cleanup()

    def ask(self, method, path, body=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_port)
        c.request(method, path, body, {k.replace("_", "-"): v for k, v in headers.items()})
        r = c.getresponse()
        out = r.status, r.read()
        c.close()
        return out

    def test_a_game_is_fetched_once_then_read_from_disk(self):
        self.assertEqual(self.ask("GET", "/api/game?id=401000001")[0], 200)
        n = len(self.seen)
        self.assertEqual(self.ask("GET", "/api/game?id=401000001")[0], 200)
        self.assertEqual(len(self.seen), n)
        self.assertEqual(json.loads(self.ask("GET", "/api/saved")[1])["saved"][0]["home"], "Utah Jazz")

    def test_the_demo_game_opens_without_the_internet(self):
        app.DEMO = self.old[3]
        demo = json.loads(self.ask("GET", "/api/saved")[1])["demo"]
        self.assertEqual(len(demo), 1)                     # the sample decisions file is not listed as a game
        status, body = self.ask("GET", "/api/game?id=" + demo[0]["id"])
        self.assertEqual((status, self.seen), (200, []))
        self.assertGreater(len(json.loads(body)["markets"]), 100)

    def test_save_decisions(self):
        ok = {"Content_Type": "application/json"}
        good = json.dumps({"game": {"id": "401000001"}, "run": "1767225600000"})
        self.assertEqual(self.ask("POST", "/api/decisions", good, **ok)[0], 200)
        self.assertEqual(os.listdir(app.DECISIONS), ["401000001_1767225600000.json"])
        bad = json.dumps({"game": {"id": "../../x"}, "run": "1767225600000"})
        self.assertEqual(self.ask("POST", "/api/decisions", bad, **ok)[0], 400)

    def test_other_web_sites_and_odd_paths_are_refused(self):
        self.assertEqual(self.ask("GET", "/api/saved", Origin="https://example.com")[0], 403)
        self.assertEqual(self.ask("GET", "/api/saved", Host="example.com")[0], 403)
        for p in ("/../app.py", "/app.py", "/api/game?id=../x", "/api/games?team=../..&season=2026"):
            self.assertIn(self.ask("GET", p)[0], (400, 404))
        self.assertEqual(self.seen, [])


if __name__ == "__main__":
    unittest.main()
