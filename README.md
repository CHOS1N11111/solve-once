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

The question mark in the header opens the demo guide and reset control. Reset restores nine reviewed tickets and seven active fixes. Use fictional details for new tickets. Ambiguous or unknown issues require a manual reply and cannot teach a new rule.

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

Each run starts with an empty set of approvals. The full replay reads the oldest tickets first, approves one synthetic solution per issue family and processes 24 repeats. JSON reports go into the ignored `reports/` directory. Import one through **Insights** to inspect each trace. Imported measurements are self-reported.

| Metric | Interpretation |
| --- | --- |
| Expected answers | Issue and response match the fixture labels. This measures consistency on a small synthetic dataset. |
| Verified reuses | The search returned the exact approval from the same run. A guide fallback can be correct without earning a reuse. |
| Cross-agent reuses | The author of the retrieved fix and the responding agent differ. |
| Context tokens | Exact `o200k_base` token count of the ticket and the evidence prepared for a reply. No model inference or billing is measured. |
| Processing time | Elapsed workflow time including retrieval and any save. Reviewer actions are simulated in the benchmark. Scoring and token counting are excluded. |
| Workflow steps | Number of executed actions recorded in a ticket trace. |

Browser timings depend on clock resolution. Keep local simulations and live results separate. The inbox uses the local Orbit playbook and does not read or update the evaluation store.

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
- [Meko transport](tools/meko.ts)

## License

[MIT](LICENSE). The web build includes third-party notices for React, Inter, Lucide and the tokenizer in `dist/third-party-licenses.md`.
