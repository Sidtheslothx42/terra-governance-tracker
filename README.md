# Terra Governance Tracker

Visual, read-only governance tracker for **Terra 2.0 (LUNA, phoenix-1)** and **Terra Classic (LUNC, columbus-5)**.

Live: https://sidtheslothx42.github.io/terra-governance-tracker/

## What's on the site

- **Overview** per chain (Both / LUNA / LUNC switch): voting and deposit counts, passed/rejected totals, turnout, latest result, active proposal cards (or the latest finished one), recent outcome strip, governance params, community pool with USD values.
- **Proposals**: voting, deposit (with deposit progress) and recently finished proposals. Click any proposal for a detail drawer: tally bar with threshold marker, turnout vs quorum, dates in UTC, deposit, proposer, explorer link (Mintscan for LUNA, Terra Classic Finder for LUNC), sanitised markdown description and messages.
- **Validators**: validator vote matrix for each proposal in voting (top validators by voting power, colour-coded votes, sortable, "% of voting power that hasn't voted"). The DeepState validator is tagged on LUNA. With nothing in voting, the bonded validator list is shown.
- **History**: pass-rate donut, outcome breakdown (passed / rejected / vetoed / no quorum / failed deposit), proposals per month, turnout trend, filterable and searchable past proposals.
- **My votes**: optional address lookup, stored only in the viewer's browser.
- **Alerts**: opt-in browser alerts for new proposals and voting ending within 24h (while the tab is open).
- **Embed mode**: automatic when framed, or `?embed=1`; `?embed=0` disables it.

All times are UTC.

## Data

- Browser queries public LCDs directly (CORS enabled), with fallbacks:
  - LUNA: terra-rest.publicnode.com, terra-lcd.publicnode.com, terra2-api.meshrpc.com, terra-api.cosmosrescue.dev:8443
  - LUNC: terra-classic-lcd.publicnode.com, lcd.terra-classic.hexxagon.io
- Gov v1 is used first, with v1beta1 as fallback.
- The hourly GitHub Action (`.github/workflows/snapshot.yml`) writes:
  - `data/luna.json`, `data/lunc.json`: proposal list, params, validators, bonded stake, community pool, prices, captured validator votes, turnout history.
  - `data/luna-texts.json`, `data/lunc-texts.json`: full proposal titles, summaries/descriptions, message types and trimmed messages, final tallies, status and dates.
- Turnout for finished LUNA proposals since about September 2026 is backfilled from archive state (terra-api.polkachu.com). Public LUNC nodes are pruned, so LUNC turnout is recorded from snapshots while proposals are in voting.

## Code layout

Plain HTML/CSS/JS modules, no build step. `js/lcd.js` (chain client), `js/gov.js` (normalisation and outcome logic), `js/data.js` (loading and merging), `js/views.js` (tab rendering), `js/app.js` (routing and shell), `js/alerts.js`, `js/embed.js`. Tabs are registered in the `TABS` map in `js/app.js`.

## Checks

```
node test/check.mjs
node scripts/build-gov.mjs
node scripts/stamp-version.mjs
```
