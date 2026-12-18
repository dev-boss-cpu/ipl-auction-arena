# Data sources, verification and limitations

Retrieved 18 Dec 2026. Nothing is fabricated: values that can't be computed or verified are `null` and shown as "Data unavailable".

| Data | Source | How used |
|---|---|---|
| Ball-by-ball IPL 2008 → 2026 final (1,243 matches, through 31 May 2026) | [Cricsheet](https://cricsheet.org/downloads/ipl_json.zip), Open Data Commons Attribution 1.0, via the GitHub mirror `ritesh-ojha/IPL-DATASET` (cricsheet.org itself was blocked from the build machine). Bundled as `data/raw/ipl_json.zip` | All IPL statistics: career, per-season, phase splits, pace/spin and LHB/RHB matchups, last 10 innings/spells, fielding; league baselines |
| 2026 retentions, purses, slots | [iplt20.com retentions](https://www.iplt20.com/news/article/tata-ipl-2026-player-retentions-announced) | Team seeds (`data/sources/retentions2026.json`) |
| Auction summary (77 sold, 29 overseas, final purses) | [iplt20.com/auction/2026](https://www.iplt20.com/auction/2026) | Verification targets in tests |
| Sold list with sets, base price and underbidder (65 lots) | [Wisden](https://www.wisden.com/series/ipl-2026/cricket-news/ipl-2026-auction-full-list-of-players-sold-along-with-final-bid-price) | `auction2026_sold.csv` |
| Remaining 12 sales and base prices | The Federal, WION and ESPNcricinfo live coverage | `auction2026_sold.csv` (final round) |
| 79 unsold players with base prices | Outlook India | `auction2026_unsold.csv` |
| Regulations 2025–27 (salary cap ₹151 Cr for 2026, match fees, Impact Player) | [iplt20.com](https://www.iplt20.com/news/article/ipl-governing-council-announces-tata-ipl-player-regulations-2025-27) | `rules.ts` |
| Overseas max-fee rule (₹18 Cr) | ESPNcricinfo, Business Today | `rules.ts` `playerFee` |
| Post-auction change: Mustafizur Rahman released (3 Jan 2026) | ESPNcricinfo | availability flag (not applied in the recreation) |
| DOB / styles for 193 players | `ritesh-ojha/IPL-DATASET` players file (MIT) | ages, matchup styles |
| Nationality, role, batting hand, bowling style, capped status, tags | **curated** `data/sources/player_meta.psv` (general cricket knowledge; `?` = unverified) | classifications, overseas flag |

## Verification performed
- The sum of the 77 sale prices is ₹215.45 Cr. Per-team spend plus remaining purse equals each team's pre-auction purse, and all 10 match the official final purses (for example KKR ₹63.85 Cr spent, ₹0.45 Cr left). Every squad totals 25, and the overseas count is 29.
- Career totals spot-checked: Kohli 9,336 runs (8,661 through 2025 + 675 in 2026), Bumrah 18 wickets in 2025, Chahal 16 in 2025.
- Name resolution between auction names and Cricsheet registry names is logged in `data/processed/name-resolution-report.txt`. Common surnames require explicit aliases (`aliases.json`) to avoid false matches.

## Known gaps
- **Capped status** is curated. It gives 40 uncapped among the 77 sold, against the official 38, so two records are wrong and unidentified. Capped status only affects a minor valuation proxy.
- **International, domestic and injury data** isn't available as open data. The valuation's "international" component uses capped status as a labelled proxy.
- 61 of the 329 players have no IPL appearances (uncapped domestic players and overseas debutants), so their IPL statistics are unavailable and their ratings lean on base price.
- Roles for 23 obscure uncapped players (and a few more batting/bowling styles) are unverified (`?`).
- **Photos** aren't bundled (licensing). Use Admin → Player photographs with licensed URLs.
- Twenty-six recent IPL players outside the 2026 lists are included with stats only, flagged as unverified and excluded from auction pools.

## Updating the data
1. Download a fresh `ipl_json.zip` from Cricsheet and unzip it into `data/raw/cricsheet`.
2. Edit the files in `data/sources/`, or use the Admin page (`/admin`, which needs `ADMIN_TOKEN`). It replaces the file, re-runs ingestion and hot-reloads, and restores the previous file if ingestion fails.
3. Run `npm run ingest`, then check `name-resolution-report.txt`.
