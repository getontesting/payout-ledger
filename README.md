# Payout Ledger

A Forge app for Jira that plans multi-currency payouts for Celo stablecoin corridors, checks FX
rates before money moves, and keeps an audit trail on the issue.

Codegeist 2026 submission · Bonus prizes: **Best Agents (Rovo)** and **Best app with Atlassian MCP**.

## The problem

A freelancer or small team gets paid in USD₮ on Celo and has to pay people in local stablecoins:
IDRX in Indonesia, cNGN in Nigeria, wBRL in Brazil, wCOP in Colombia. The spreadsheet work in
between is where money is lost:

- **Float math.** `0.1 + 0.2` is not `0.3` in JavaScript. Multiplying an amount by a 6-decimal rate
  in floats silently moves cents.
- **Token-scale mistakes.** USDT has 6 decimals, some tokens 18. A rate typed as `16.3255` instead
  of `16325.5` is a 1000x error that looks like a normal number.
- **Spreadsheet mangling.** Excel turns addresses into `1.23457E+17` and strips leading zeros.
- **No audit trail.** Once a payout is sent, the hash lives in someone's chat history.

## What the app does

| Surface | What you get |
|---|---|
| Jira global page / issue panel | Paste a payout CSV, preview exact conversions per corridor, save the plan on the issue, record sent transaction hashes |
| Rovo agent `Payout Ledger Agent` | "Plan payouts for this CSV", "Is this FX rate plausible?", "Which corridors are configured?" |
| MCP tools (`rovo:mcp`) | `preview-plan-action`, `check-rate-action`, `list-corridors-action` exposed to Rovo Studio agents and external MCP clients |
| Jira comment | Every recorded payout becomes a comment with a CeloScan link, written as the user |
| Daily scheduled trigger | Comments once on issues whose saved plan has had no payout after 3 days |

The agent never sends a transaction and never claims it did: the person signs and sends; the app
computes, checks and records.

## Correctness

Money is never a JavaScript number. `src/lib/money.js` works on scaled `BigInt`s:

```
1,234,567.89 × 16,325.5 = 20,154,938,088.195   exact
```

- Conversions round **down** to the settlement token's decimals: never promise more than produced.
- `checkRatePlausibility` rejects a quote whose deviation from a reference rate exceeds a limit,
  catching token-scale mistakes (1000x) as well as fat fingers.
- CSV parsing handles a BOM, CRLF, quoted commas and `""` escapes; mangled addresses are rejected
  with a readable message instead of being silently truncated.
- Every resolver validates its payload again. The UI is not a security boundary.

## Architecture

```
manifest.yml            Forge modules: global page, issue panel, Rovo agent, 3 actions, MCP server,
                        daily scheduled trigger
src/index.js            Resolvers + Rovo action handlers (validation, storage, Jira comments)
src/lib/money.js        Exact decimal arithmetic on BigInt
src/lib/payouts.js      Corridor conversion, per-recipient totals, rate plausibility
src/lib/csv.js          CSV parsing and address normalization
src/lib/store.js        Plan/history/corridor persistence (storage injected, testable)
src/lib/reminders.js    Stale-plan detection for the daily payout reminder
src/lib/validate.js     Payload validation shared by resolver and UI
src/frontend/index.jsx  UI Kit 2 interface (global page and issue panel)
resource/agent/         Rovo agent prompt
test/                   node:test suites, no Forge runtime required
```

Storage is `@forge/kvs` (Key-Value Store), scoped per installation. Plans are keyed by issue,
corridor configuration is shared by the installation, and history is capped at 50 entries per issue.

## Run it

```bash
npm install
npm test                      # 48 tests, no Atlassian account needed
```

To deploy (needs your Atlassian login):

```bash
npx @forge/cli login
npx @forge/cli register        # writes the real app.id into manifest.yml
npx @forge/cli deploy
npx @forge/cli install --product jira
```

`forge register` writes the real `app.id` into `manifest.yml`; the placeholder committed here is
replaced by the CLI.

## Tests

`npm test` runs 48 tests with `node:test`, including:

- exact decimal arithmetic against cases where floats fail;
- floor rounding and per-recipient grouping;
- a 1000x rate mistake being rejected;
- BOM/CRLF/quoted CSV input and mangled-address rejection;
- storage round-trips with a fake KVS;
- **Atlassian's own manifest validator** (`@forge/manifest`) on the real `manifest.yml`;
- static UI checks: no `label` prop on UI Kit inputs, event-based `onChange`, every invoked
  resolver defined in the backend, no float formatting in the UI.

## Known dependency advisories

`npm audit` reports 17 advisories (9 moderate, 8 high) inside Forge platform packages:
`@forge/react` pulls `@atlaskit/adf-schema`/`prosemirror-view`, and `@forge/manifest` pulls
`cheerio`. All direct dependencies are at their latest published versions, and the suggested fixes
are major *downgrades* of platform packages. They are documented rather than force-overridden,
because an override would break the Forge runtime in ways that cannot be tested outside an
Atlassian site.

The Forge CLI is not a project dependency (run it with `npx @forge/cli`); keeping it out of
`package.json` removed the one critical advisory that came from its bundled tooling.

## Submission checklist

- [x] Forge app with Jira integration (global page + issue panel)
- [x] Rovo agent module (`rovo:agent`) for the Best Agents bonus
- [x] MCP server module (`rovo:mcp`) for the Best app with Atlassian MCP bonus
- [x] Tests and manifest validation in CI
- [ ] `forge register` (needs the owner's Atlassian login)
- [ ] `forge deploy` + installation link for judges
- [ ] Demo video on YouTube (< 5 minutes, shows the app working)
- [ ] Devpost submission: description, category, bonus prize write-ups
