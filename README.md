# SolveOnce

When one support agent solves a problem, the next can reuse the reviewed steps, trace them to the original ticket and check that the approval still applies.

[Try ticket #1047](https://chos1n11111.github.io/solve-once/#inbox/1047) | [Inspect the Meko run](https://chos1n11111.github.io/solve-once/#insights) | [Watch the demo](https://chos1n11111.github.io/solve-once/demo.mp4) | [Read the slides](https://chos1n11111.github.io/solve-once/SolveOnce.pdf)

![Iris retrieves Theo's approved answer for a differently worded Slack request. The result shows ticket 1047, its revision, expiry and the reviewed steps.](docs/handoff.webp)

## Try a handoff

The [demo](https://chos1n11111.github.io/solve-once/) runs in your browser with fictional Orbit tickets. No account or API key is required. Iris and Theo use deterministic rules. No messages go to customers.

1. Open [#1047](https://chos1n11111.github.io/solve-once/#inbox/1047) and choose **Check context**. Theo starts with a guide for a Slack channel that went private.
2. Review the reply. Leave sharing checked and choose **Approve & resolve**. Choose **Publish to local index**, inspect the reusable record and select **Publish fix**.
3. Choose **Test a new session**, reload and **Search shared memory**. Iris gets a different question. Her answer should cite #1047 without a model call.
4. In **Memory**, open the Slack fix and **Retire fix**. Repeat the [same lookup](https://chos1n11111.github.io/solve-once/#handoff/slack). The old record can still appear in search, but its answer is withheld.

For a case outside the guide, choose **New ticket → Board freeze**. Try the specialist example against a paraphrase and an offline exception. The [walkthrough](docs/walkthrough.md) also covers corrections, conflicts, translations and resetting the demo.

## What Meko changes

The Node integration connects both agents to one Meko datapack through MCP. A reviewer approves the procedure and explicitly publishes it with `memory_add`. On an independent lookup, the agent sends the incoming question to `context_search`. The app checks the returned procedure against the current approval fingerprint, scope, language and expiry. A verified hit skips generation. Conflicts go to review.

[Replay the recorded comparison](https://chos1n11111.github.io/solve-once/#insights) to inspect one run with Meko and a model on 36 synthetic English tickets. The interactive demo uses browser storage. Viewing the recording never contacts either service.

| Tickets | Control, mean time | Shared, mean time | Control tokens | Shared tokens | Shared operations per ticket |
| --- | ---: | ---: | ---: | ---: | ---: |
| 12 first encounters | 4.40 s | 7.28 s | 3,079 | 3,079 | 3 |
| 24 repeats | 4.47 s | 2.15 s | 6,383 | 0 | 1 |
| All 36 | 4.45 s | 3.86 s | 9,462 | 3,079 | 1.67 |

**All 24 repeats reused an approved fix.** Twelve came from another agent. For example, Theo used Iris's fix from #1013 on #1037. Switch **Ticket replay** to **Cross-agent** to inspect that handoff.

Repeat tickets took 51.9% less time on average, with 21 of 24 faster than their controls. Across all tickets, model tokens fell by 67.5% and mean service time fell by 13.2%. Search and publication made first encounters slower. Overall P90 rose from 6.10 s to 8.14 s.

A control ticket uses one generation. The shared workflow used 36 searches, 12 writes and 12 generations. The experiment made 36 model calls in total, including 24 control-only calls. First encounters shared the generated draft across both workflows and published the reviewed guide procedure. Both passed 36/36 synthetic rule checks. Timings exclude initial connection, discovery and human review. These results describe one run and do not establish production accuracy.

## Run locally

Use Node.js 24.13 or later and npm.

```sh
npm ci
npm run dev
```

Open [the workspace](http://127.0.0.1:5173/#inbox/1047). To inspect the [sanitized sample](docs/support-replay.json) or build a static copy with the replay, run the following commands.

```sh
npm run analyze -- docs/support-replay.json
npm run build:replay -- docs/support-replay.json
npm run preview
```

Open [the recorded run](http://127.0.0.1:4173/#insights). The sample contains synthetic IDs, counters, checks and timings rounded to 0.1 ms. It excludes prompts, replies, credentials and service identifiers.

- [Operations and evaluation](docs/operations.md) explains how to configure Meko and a model, check usage limits, run a paired comparison and test 48 additional transfer tickets.
- [Approval logic](src/assist.ts), [Meko adapter](tools/meko.ts) and [comparison runner](tools/compare.ts) implement the shared workflow.
- `npm test` runs offline tests. `npm run build` creates a static app without the recording.

Built for [ContextCon, Agentic Support](https://www.hackerearth.com/lp/challenges/contextcon). Released under the [MIT License](LICENSE).
