# Game Replay

Replay a past NBA game one play at a time, with the prices people were trading at on Kalshi. Decide what you would have done,
then let your own Claude coach you in plain words.

It is for practice only. It cannot place real orders, it needs no trading account, and it is not financial advice.

## Start

You need Python 3.9 or newer. There is nothing else to install.

1. On this page press **Code**, then **Download ZIP**, and unzip it.
2. Open a terminal in that folder and run:

   ```bash
   python3 app.py
   ```

3. Open http://127.0.0.1:8765 in your browser.

This page on GitHub only shows the files. The app has to run on your computer, because Kalshi does not let web pages read its
prices directly.

## Play

1. Find a game by team or by date. Scores stay hidden.
2. Press **Replay**. The app gets that one game and keeps it in `games/` on your computer. The first time can take a minute.
3. Step through with **Next play** or **Next score**, or press **Play**.
4. Choose a price, say why in one sentence, and press **Buy**. Or press **I would not trade here**, which counts too.

**Example.** Utah is at 40¢. That means people think Utah wins about 40 times out of 100. You buy 10 contracts for $4. If Utah
wins you get $10, so you make $6. If Utah loses you get nothing, so you lose $4.

**Try the demo first.** The start page has one game ready, Phoenix at Utah from November 29, 2026, so nothing is downloaded. To see
the coaching without playing, ask Claude Code: `/game-coach use demo/sample_decisions.json`. Those decisions are made up.

## Get coached by your Claude

Press **Save for Claude** when you finish. Then pick one:

- **Claude Code:** open this folder in [Claude Code](https://code.claude.com/docs) and type `/game-coach`. You use your own
  Claude sign-in or your own API key, set up in Claude Code. This app never asks for a key, so never type one into it.
- **Any Claude chat:** press **Copy for Claude** and paste.

The coaching is general on purpose: "it was still too early", "that almost never happens", "slow down". It will not tell you what
to bet on.

## Good to know

- Prices are one-minute steps. An order is filled at the **next** minute's price, so you cannot see a basket and still buy at the
  old price.
- You buy at the price sellers were asking and sell at the price buyers were offering. Fees are not included, so real results
  would be a little worse. The app does not check how many contracts were really for sale.
- Some games have no prices, or only some of them. For older games the app gets the most traded lines only.
- Plays come from ESPN's public pages, which are unofficial and can change or stop. Prices come from Kalshi's public data. Only
  the demo game is included: each person downloads their own games, so please follow both sites' terms. This project is not connected to
  the NBA, ESPN or Kalshi.
- The hints in the saved file (too early, almost impossible, and so on) are common sense, not proven rules.
- If betting stops being fun, take a break and talk to someone. In the US you can call or text 1-800-GAMBLER.

## For developers

`app.py` is the local server, `web/engine.js` the trading rules, `web/app.js` the page, and `.claude/skills/game-coach/SKILL.md`
the coaching. Tests need no internet and use an invented game:

```bash
python3 -m unittest discover tests
node tests/test_engine.js
```

## License

[MIT](LICENSE). It covers this code, not the game or price data, in the demo or downloaded.
