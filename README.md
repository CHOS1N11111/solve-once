# SolveOnce

A support team should be able to use a correction from yesterday's ticket without repeating yesterday's investigation. SolveOnce lets a reviewer approve a fix, shows which ticket taught it, and checks that another agent can retrieve the same revision.

Built for [ContextCon · Agentic Support](https://www.hackerearth.com/lp/challenges/contextcon). Orbit, the product in the demo, is fictional. The dataset contains 36 synthetic tickets across 12 issue families.

## Run locally

Use Node.js 24.13 or later and npm.

```sh
npm ci
npm run dev
```

Open [the workspace](http://127.0.0.1:5173/). The default app runs in the browser, uses local storage and needs no API keys. Iris and Theo are rule-based agents. All messages stay in the demo.

### Try the workflow

1. Open [ticket #1047](http://127.0.0.1:5173/#inbox/1047). Theo finds an Orbit guide about Slack notifications but has no approved fix for this issue.
2. Edit the proposed fix. Leave **Save this fix to shared memory** checked and choose **Approve & resolve**.
3. Follow **Similar ticket #1035**. Iris uses the revised text. Select the source link to inspect the original review.
4. In **Memory**, retire the Slack fix. Reopen #1035 while it is still unresolved. The retired reply is blocked until a reviewer supplies a replacement. Resolved tickets keep their history.

Click the **AR** avatar to open the fictional **Alex Rivers** account menu. [Profile](http://127.0.0.1:5173/#profile) shows your reviews, active shared solutions and escalations, excluding preloaded sample reviews. Edit the demo name and bio or open **Settings**. Changes stay in this browser without creating an account.

Settings control the **7, 30 or 90 day** lifetime and default sharing for new approvals. Each review can override sharing. Existing expiry dates stay unchanged. Open the demo guide or reset control from the question mark or account menu. Reset restores nine reviewed tickets and seven active fixes.

### Review memory over time

In **Memory**, inspect a fix's source and revision. Report an incorrect fix with a reason to block reuse. Approve a corrected revision to restore reuse. Expired fixes require renewal. Retiring a fix stops reuse and preserves its history.

Sharing a different reply for an approved issue pauses both versions. Compare them in Memory and choose which to keep. If neither is correct, withdraw both with a reason and supply a correction. Resolved tickets retain their original replies and source revisions.

### Try another language

The interface is in English. Ticket routing and approved replies support **English, Chinese and Spanish** for the bundled issue families. Choose **New ticket** (+), select the **Chinese** or **Spanish** export preset, and create the ticket to try localized reuse.

Bundled fixes include reviewed translations. After a custom revision, approve each missing translation in Memory before reuse in that language. Unknown or ambiguous requests require human review and cannot teach new routing rules. Language support uses deterministic fixtures.

## Run an isolated handoff

[Handoff](http://127.0.0.1:5173/#handoff) rehearses two tickets without changing the inbox. Select the specialist revision on #1024 and check what Iris retrieves on #1048. A match requires the exact approved record, including the source ticket and a unique run ID. Missing, older or modified records cannot count as successful reuse.

To exercise the client and server together with a local store, run the following commands.

```sh
npm run build
npm run handoff
```

Open [the dedicated session](http://127.0.0.1:4174/?handoff=1). The process serves one handoff. Reloading shows its current state. Stop the process before starting a new session.

### Optional Meko context store

The dedicated session and evaluator support the [Meko MCP server](https://docs.mekodata.ai/reference/mcp-server/). The Node process handles authentication. Use a dedicated test datapack. Both agents operate under one account with distinct agent IDs. The app never promotes memories to other accounts.

| Workflow | Preview command | Maximum context searches | Maximum memory writes |
| --- | --- | ---: | ---: |
| Interactive pair with human approval | `npm run handoff -- --meko` | 2 | 1 |
| Automated pair with simulated approval | `npm run evaluate -- --meko --pair` | 2 | 1 |
| Full automated replay | `npm run evaluate -- --meko` | 36 | 12 |

The commands in the table only print plans. For a live run, verify available quota, set `MEKO_API_KEY` and `MEKO_DATAPACK_ID` in the server process environment, and append `--confirm-live` to the chosen command. Never use a client-visible `VITE_` variable for credentials.

The live client establishes an MCP session, checks tool schemas and calls `context_search` and `memory_add`. It sends synthetic ticket queries and approved synthetic records. The server accepts a choice between two predefined fixes. It cannot forward free-form inbox messages. The interactive session connects on **Search as Theo**. The automated evaluator starts immediately when explicitly enabled. Each process enforces its own operation limits. An error stops the run without retrying. A successful write may persist even if a later step fails.

The adapter has been exercised with simulated MCP responses. A live service run is still needed to verify the deployed schemas, result format and indexing latency.

## Measure reuse

Open **Insights** and choose **Run local benchmark**, or run the evaluator from a terminal.

```sh
npm run evaluate -- --pair
npm run evaluate
```

Each run starts with an empty set of approvals. The full replay reads the oldest tickets first, approves one synthetic solution per issue family and processes 24 repeats. Every ticket also gets an independent guide-only control using the same ticket, playbook and token counter, without a memory search or save. The control prepares the full guide response and simulates fixture approval. The shared arm can skip that simulated review only after verifying the exact approved record.

**Insights** compares the paired arms, including a repeats-only view. First-versus-repeat figures describe different ticket groups and do not measure paired improvement. Traces show actions, timing and correctness. Evaluator reports go into the ignored `reports/` directory and can be imported into Insights. Imported measurements are self-reported. Legacy reports without controls remain viewable without paired comparisons.

Insights also runs independent local **memory checks** through `memoryChecks` in [src/checks.ts](src/checks.ts). They cover incorrect fixes, expiry and renewal, conflicts, multilingual reuse, translation approval and uncertain routing. Each shows its expected and actual outcome. These isolated checks do not count as benchmark tickets or change your inbox.

Expand **Inbox reviews** to see which suggested fixes the demo reviewer accepted unchanged or edited. Cross-agent and cross-language counts include unchanged approvals only. These local counts exclude the preloaded history and stay out of exported reports.

| Metric | Interpretation |
| --- | --- |
| Expected answers | Scoring checks the issue ID and a fixed set of English action phrases independent of the current guide. This measures fixture consistency and cannot establish model quality. |
| Verified reuses | The search returned the exact approval from the same run. A guide fallback can be correct without earning a reuse. |
| Cross-agent reuses | The author of the retrieved fix and the responding agent differ. |
| Context tokens | Exact `o200k_base` token count of the ticket and the evidence prepared for a reply. No model inference or billing is measured. |
| Processing time | Elapsed workflow time including retrieval and any save. Reviewer actions are simulated in the benchmark. Scoring and token counting are excluded. |
| Workflow steps | Number of executed actions recorded in a ticket trace. |
| Simulated reviews avoided | Correct shared replies with a verified approval that skip fixture review. This does not measure human time saved. |

Browser timings depend on clock resolution. Keep local simulations and live results separate. The inbox uses the local Orbit playbook and does not read or update the evaluation store.

### Repeat local measurements

```sh
npm run measure
```

This local runner uses `o200k_base`, one warmup and 15 measured replays with fresh stores. It fails if any non-clock result changes between rounds. Coverage remains **36 unique synthetic tickets**, including 24 repeats. Replays add no independent cases. No credentials, Meko service or model are used.

The terminal reports **all**, **first** and **repeats** groups for all 36 tickets, the 12 first encounters and the 24 repeats. Each compares baseline and shared tokens, steps, correctness, verified and cross-agent hits, simulated reviews avoided and timing. Median and p90 use linear interpolation over 15 per-round mean times.

Results are saved in an ignored `reports/local-measurement-<UUID>.json` file, separate from importable evaluator traces. The JSON includes run metadata, `uniqueTickets`, `measuredRounds` and `all`/`first`/`repeats` groups. Each contains `baseline` and `shared` metrics, reuse counts, `simulatedReviewsAvoided` and total `tokenDelta` for baseline minus shared tokens.

Repetition reduces clock noise. Timing includes retrieval and saves but excludes counting and scoring. Fixture review has no invented human delay. Searching and verification can make shared memory slower locally. Real Meko searches can add service latency. These results do not establish production speed, model quality, monetary savings or human review time saved.

## Development

```sh
npm test
npm run build
npm run preview
```

Tests use in-memory stores and mocked transports. The production build in `dist/` can be hosted as a static app. Only the dedicated local server and the command-line evaluator can activate Meko.

- [Ticket data and playbook](src/data.ts)
- [Review and retirement rules](src/workspace.ts)
- [Interactive handoff](src/handoff.ts)
- [Benchmark and scoring](src/benchmark.ts)
- [Local paired measurement runner](tools/measure.ts)
- [Independent memory checks](src/checks.ts)
- [Meko transport](tools/meko.ts)

## License

[MIT](LICENSE). The web build includes third-party notices for React, Inter, Lucide and the tokenizer in `dist/third-party-licenses.md`.
