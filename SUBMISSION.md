# Codegeist 2026 submission draft

This file holds the text for the Devpost form. Fill in the bracketed links once the app is
deployed. Do not submit before the installation link works for a judge.

## Project name

Payout Ledger

## Tagline (one line)

Exact multi-currency payout planning for Celo stablecoin corridors, with an audit trail in Jira.

## Category

Apps for Business Teams

(Finance and operations teams paying contributors in local stablecoins.)

## Bonus prizes

- **Best Agents (Rovo/Assignable agents)**: the app defines a `rovo:agent` with three actions
  (`preview-plan-action`, `check-rate-action`, `list-corridors-action`).
- **Best app with Atlassian MCP**: the same actions are exposed through a `rovo:mcp` module, so
  Rovo Studio agents and third-party MCP clients can use them.

## Inspiration

A freelancer paid in USD₮ on Celo has to pay people in IDRX, cNGN, wBRL or wCOP. The conversion
itself is easy; the spreadsheet around it is where money disappears: floats that lose cents,
rate typos that are off by 1000x, addresses mangled into scientific notation by Excel, and no
record of what was sent.

## What it does

- Paste a payout CSV (recipient, amount, corridor, label).
- Preview exact conversions per corridor, with gross, fee and settled amounts, and totals per
  recipient.
- Save the plan on the Jira issue.
- Record a sent transaction hash; the app stores it and comments on the issue with a CeloScan
  link as the user.
- Ask the Rovo agent to plan a batch, check an FX rate, or list corridors. The same actions are
  MCP tools.

## How I built it

Forge (UI Kit 2 for the interface, `@forge/kvs` for storage, `@forge/api` for Jira REST), with
money handled as scaled `BigInt` decimals instead of JavaScript numbers. 45 `node:test` tests
cover the arithmetic, CSV edge cases, storage, the Rovo/MCP action logic, the UI contract and
Atlassian's own manifest validator.

## Challenges

- UI Kit 2 inputs report serialisable events, not values, and have no `label` prop; labels are
  separate elements tied by id.
- `@forge/api`'s legacy `storage` export is gone from current versions; storage now lives in
  `@forge/kvs` and needs the `storage:app` scope.
- The manifest is a contract: a typo fails at deploy time. Running Atlassian's `@forge/manifest`
  validator inside the test suite catches it locally.

## What's next

- Textile FX quotes fetched live instead of manually configured corridors.
- Batch recording of already-sent transactions by reading Celo receipts.
- Marketplace listing.

## Built with

Forge, React, UI Kit 2, Atlassian MCP (`rovo:mcp`), Rovo agents, Node.js, BigInt arithmetic.

## Links

- Repository: https://github.com/getontesting/payout-ledger
- Installation link for judges: [fill in after `forge deploy`]
- Demo video: [fill in after recording]

## Demo video script (under 5 minutes)

1. **0:00 Problem (20 s)**: show the float bug `0.1 + 0.2 !== 0.3` and a rate typo `16.3255` vs
   `16325.5`. One sentence each.
2. **0:30 Open the app in Jira (30 s)**: Apps → Payout Ledger. Point out the three tabs.
3. **1:00 Corridors (40 s)**: edit a rate, save, reload the page to show it persisted.
4. **1:40 Plan (90 s)**: paste a CSV with a quoted comma and an address in mixed case, parse it,
   build the preview, show the per-recipient totals. Try an amount that would round up and show
   the settled amount rounds down.
5. **3:10 Record payout (30 s)**: paste a real Celo transaction hash, record it, show the Jira
   comment with the CeloScan link.
6. **3:40 Rovo agent (50 s)**: ask "Is 16.3255 plausible against 16300?" and show the rejection;
   then "Plan payouts for this CSV".
7. **4:30 Close (15 s)**: tests running (`npm test`), then one sentence on who it is for.

Never show a transaction hash the app did not really record, and never claim a payout was sent
when only the plan was saved.
