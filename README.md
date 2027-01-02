# SolveOnce

A Slack channel goes private and alerts stop. Theo solves the problem. When a second customer asks Iris why a connected integration has gone quiet, SolveOnce brings up Theo’s reviewed fix, its source ticket and its expiry date.

[Try ticket #1047](https://chos1n11111.github.io/solve-once/#inbox/1047) · [Watch the demo](https://chos1n11111.github.io/solve-once/demo.mp4) · [View the slides](https://chos1n11111.github.io/solve-once/SolveOnce.pdf) · [Explore the results](https://chos1n11111.github.io/solve-once/#insights)

![Iris retrieves Theo’s approved Slack fix from ticket #1047.](docs/handoff.webp)

## Try a handoff

The browser demo uses a local index and sample tickets from Orbit’s support team.

1. Open [#1047](https://chos1n11111.github.io/solve-once/#inbox/1047) and choose **Check context**. Theo finds the steps to reconnect the channel and send a test alert.
2. Review the reply, leave sharing checked and choose **Approve & resolve**. Open **Publish to local index**, check the proposed fix and select **Publish fix**.
3. Choose **Test a new session**, reload the page and select **Search shared memory**. Iris gets Theo’s approved answer, linked to #1047.
4. Open the Slack fix in **Memory** and select **Retire fix**. Repeat the [same search](https://chos1n11111.github.io/solve-once/#handoff/slack). Iris now sees **No approved match**.

For a new issue, choose **New ticket → Board freeze**. Try the specialist’s fix on two similar requests. One customer is working offline. That detail changes which instructions apply. The [walkthrough](docs/walkthrough.md) covers this example, translations, corrections and conflicting fixes.

## How Meko shares a fix

Two agents connect to the same Meko datapack through MCP. A reviewer decides which steps to publish with `memory_add`. The next agent sends the new customer’s question to `context_search`. SolveOnce checks the returned version against its approval, scope, language and expiry. A match lets the agent reuse the fix immediately. Conflicting answers go to a reviewer.

## What changed across 36 tickets

**Agents reused an approved fix on all 24 repeat tickets.** On 12 of those tickets, the fix came from a teammate. In the [recorded Meko run](https://chos1n11111.github.io/solve-once/#insights), open **Ticket replay → Cross-agent** to see Theo use Iris’s fix from #1013 on #1037.

Both workflows handled the same 36 synthetic English tickets across 12 issues. Times and operation counts are averages per ticket. Token counts are totals.

| Tickets | Time, model only | Time with Meko | Tokens, model only | Tokens with Meko | Operations with Meko |
| --- | ---: | ---: | ---: | ---: | ---: |
| 12 first encounters | 4.40 s | 7.28 s | 3,079 | 3,079 | 3 |
| 24 repeats | 4.47 s | 2.15 s | 6,383 | 0 | 1 |
| All 36 | 4.45 s | 3.86 s | 9,462 | 3,079 | 1.67 |

Repeat tickets took **51.9% less time** on average. Across all 36 tickets, shared memory cut model tokens by **67.5%** and average time by **13.2%**. Both workflows passed the required action checks on all 36 tickets.

The control generated one draft per ticket. The shared workflow used the drafts for the 12 first encounters, published the reviewed procedures and handled each repeat with one search. Meko processed 36 searches and 12 writes. [Evaluation details](docs/operations.md#compare-and-replay-a-session) cover timing, scoring and how to reproduce the comparison.

## Run locally

Use Node.js 24.13 or later and npm.

```sh
npm ci
npm run dev
```

Open [the workspace](http://127.0.0.1:5173/#inbox/1047). To analyze the [recorded measurements](docs/support-replay.json) and include them in the static site, run the following commands.

```sh
npm run analyze -- docs/support-replay.json
npm run build:replay -- docs/support-replay.json
npm run preview
```

Open [Insights](http://127.0.0.1:4173/#insights) to inspect each ticket or export the results. The public replay contains synthetic ticket IDs, counts, checks and timings rounded to 0.1 ms.

- [Operations and evaluation](docs/operations.md) explains provider setup, usage limits and the 48-ticket transfer test.
- [Approval logic](src/assist.ts), [Meko adapter](tools/meko.ts) and [comparison runner](tools/compare.ts) implement the shared workflow.
- `npm test` runs offline tests. `npm run build` builds the standalone workspace.

Built for [ContextCon, Agentic Support](https://www.hackerearth.com/lp/challenges/contextcon). Released under the [MIT License](LICENSE).
