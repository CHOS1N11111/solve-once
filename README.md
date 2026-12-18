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

1. Open [ticket #1047](http://127.0.0.1:5173/#inbox/1047). Choose **Check context**. Theo has a guide for Slack notifications and no verified match in the search index.
2. Review or edit the reply. Leave **Save this fix to shared memory** checked and choose **Approve & resolve**. This adds a reviewed version to the browser workspace.
3. Choose **Publish to local index**, read the proposed record and select **Publish fix**. This is a separate, explicit write.
4. Open **Similar ticket #1035** and choose **Check context**. Iris verifies the exact revision from #1047. The source link opens Theo's review. The connection badge shows two searches, one write and zero model requests.
5. Retire the fix in **Memory** and reopen #1035 before resolving it. The old suggestion stays blocked even if a copy still exists in the index. Resolved tickets retain their history.

The static demo uses an in-memory index that resets on reload. Workspace approvals persist in the current browser. An active revision can be published from **Memory**. Reset the demo from the account menu to restore the starting inbox.

Click the **AR** avatar to open the fictional **Alex Rivers** account menu. [Profile](http://127.0.0.1:5173/#profile) shows your reviews, active shared solutions and escalations, excluding preloaded sample reviews. Edit the demo name and bio or open **Settings**. Changes stay in this browser without creating an account.

Settings control the **7, 30 or 90 day** lifetime and default sharing for new approvals. Each review can override sharing. Existing expiry dates stay unchanged. Open the demo guide or reset control from the question mark or account menu. Reset restores nine reviewed tickets and seven active fixes.

### Review memory over time

In **Memory**, inspect a fix's source and revision. Report an incorrect fix with a reason to block reuse. Approve a corrected revision to restore reuse. Expired fixes require renewal. Retiring a fix stops reuse and preserves its history.

Sharing a different reply for an approved issue pauses both versions. Compare them in Memory and choose which to keep. If neither is correct, withdraw both with a reason and supply a correction. Resolved tickets retain their original replies and source revisions.

### Try another language

The interface is in English. Ticket routing and approved replies support **English, Chinese and Spanish** for the bundled issue families. Choose **New ticket** (+), select the **Chinese** or **Spanish** export preset, and create the ticket to try localized reuse.

Bundled fixes include reviewed translations. After a custom revision, approve each missing translation in Memory before reuse in that language. Unknown or ambiguous requests require human review and cannot teach new routing rules. Language support uses deterministic fixtures.

## Connect a model and Meko

The interactive inbox and the comparison runner share the same [review and retrieval logic](src/assist.ts). Both default to the local index and Orbit guide. For an offline rehearsal of the browser and Node server, run the commands below and open [the bounded inbox session](http://127.0.0.1:4175/?desk=1#inbox/1047).

```sh
npm run build
npm run desk
```

### Configuration

Copy [.env.example](.env.example) to the ignored `.env.local` file or set process environment variables. The Node commands read this file. The browser needs no credentials. Keep keys out of `VITE_` variables, screenshots and public builds.

| Setting | Purpose |
| --- | --- |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | Provider base ending in `/v1`, model ID and bearer key. HTTPS is required outside loopback. |
| `LLM_API_STYLE` | `chat` for [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) or `responses` for the [Responses API](https://developers.openai.com/api/docs/quickstart). |
| `LLM_CHAT_TOKEN_FIELD` | Defaults to `max_completion_tokens`. Select `max_tokens` for providers that require it. Each request sets a 512-token output limit. |
| `MEKO_API_KEY`, `MEKO_DATAPACK_ID` | [Meko API key](https://docs.mekodata.ai/use-meko/api-keys/) and a dedicated test datapack. Iris and Theo use distinct agent IDs within the same account. |
| `MEKO_FREE_SEARCHES`, `MEKO_FREE_WRITES` | Whole numbers of remaining free operations verified manually before each run. Missing, invalid or insufficient values block startup. |

Check the account's current usage and [Meko pricing](https://mekodata.ai/pricing/) before entering these counts. They limit a single process. They cannot track concurrent sessions, verify provider billing or reserve an account balance. Count tool calls separately from MCP setup and discovery. A completed write can persist if a later operation fails.

### Preview usage

These commands print a checklist without contacting either service. Omit `--model` or `--meko` for a single-service run. Disabled services consume no remote operations.

| Workflow | Preview command | Searches | Writes | Model requests |
| --- | --- | ---: | ---: | ---: |
| Inbox with human review | `npm run desk -- --model --meko` | 2 | 1 | up to 2 |
| Two-ticket comparison | `npm run compare -- --model --meko` | 2 | 1 | 2 |
| All 36 tickets | `npm run compare -- --full --model --meko` | 36 | 12 | 36 |
| Isolated handoff | `npm run handoff -- --meko` | 2 | 1 | 0 |
| Context benchmark | `npm run evaluate -- --meko --pair` | 2 | 1 | 0 |
| Full context benchmark | `npm run evaluate -- --meko` | 36 | 12 | 0 |

After checking the plan, append `--confirm-live` to the chosen command to enable the requested services. Automated runs start immediately. The interactive desk binds to loopback and waits for explicit actions. Reloading or resetting the inbox leaves server counters intact. Service errors stop a session without an automatic retry.

### What leaves the inbox

- **Check context** previews the ticket subject and message before any external search. The [Meko MCP adapter](https://docs.mekodata.ai/reference/mcp-server/) discovers the tool schemas and calls `context_search`. Only the exact, active reviewed record in the memory bucket qualifies for reuse. Knowledge and conversation hits contribute counts only.
- A verified match skips generation. On a miss, an enabled model receives the subject, message and approved steps from the workspace or guide. Review the result, switch to the original text or edit it. Raw retrieved passages, profile fields and internal notes stay out of the prompt.
- **Publish to Meko** previews the fix and its provenance before calling `memory_add`. Approval alone only updates the workspace. Expired, disputed and withdrawn fixes cannot be published. Later reviews block obsolete versions locally without deleting remote records.

Use fictional ticket text and solutions. The adapters have offline protocol tests. Provider compatibility, deployed Meko schemas and indexing delays still require a live run.

## Compare and replay a session

```sh
npm run compare
npm run compare -- --full
```

Both commands above are offline. The first follows Theo on #1024 and Iris on #1048. The second processes all 36 tickets in chronological order. Each run has a fresh identifier. Only the pre-reviewed fixture solution for the first ticket in each family is written. Generated drafts never become automatic approvals.

When a model is enabled, each ticket gets exactly one generation for the control. On a miss both workflows use that answer. On a verified hit the shared workflow uses the approved solution, and the generation belongs solely to the control. **Actual model calls** includes those control requests. **Potential calls avoided** describes the difference if only the shared workflow ran. Usage totals come from provider responses and appear as unavailable when incomplete. Fixed phrase checks can reject valid paraphrases.

Open [Insights](http://127.0.0.1:5173/#insights) and choose **Import report** to replay the resulting `reports/session-*.json`. Compare first and repeat tickets by search, generation and write time, operation count and model tokens. Step through the sources to distinguish verified matches from misses. Imported data is self-reported.

### Build a static demo with a recorded run

Use the exact report path printed by `npm run compare` in place of the example path.

```sh
npm run build:replay -- reports/session-EXAMPLE.json
npm run preview
```

Open [the recorded session](http://127.0.0.1:4173/#insights). The build validates the report against the 2- or 36-ticket fixture sequence and embeds only the allowed fields in `dist/index.html`. They include ticket IDs, service flags, counts, timings, optional usage and pass labels. There are no prompt, answer, credential or raw search fields. Review the build before sharing. Host only `dist/` on a static site. Viewing the replay requires no API access. A plain `npm run build` produces the interactive app without a recording.

## Run an isolated handoff

[Handoff](http://127.0.0.1:5173/#handoff) rehearses two tickets without changing the inbox. Select the specialist revision on #1024 and check what Iris retrieves on #1048. A match requires the exact approved record, including the source ticket and a unique run ID.

After building, run `npm run handoff` and open [the dedicated session](http://127.0.0.1:4174/?handoff=1). One process serves one handoff. The Meko-enabled session connects on **Search as Theo**. It accepts only predefined synthetic tickets and reviewed choices.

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

The web build computes exact `o200k_base` counts for both possible context strings of every bundled ticket. The browser runs retrieval and verification on demand and looks up only the complete matching text. An unknown string stops the run. The CLI tokenizes at runtime. Browser timings depend on clock resolution. Each evaluation uses its own set of approvals.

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

Tests use in-memory stores and mocked transports. The production build in `dist/` can be hosted as a static app. Live service access is confined to the opt-in Node commands.

- [Ticket data and playbook](src/data.ts)
- [Review and retirement rules](src/workspace.ts)
- [Interactive handoff](src/handoff.ts)
- [Benchmark and scoring](src/benchmark.ts)
- [Local paired measurement runner](tools/measure.ts)
- [Independent memory checks](src/checks.ts)
- [Meko transport](tools/meko.ts) and [model client](tools/model.ts)
- [Inbox server](tools/serveDesk.ts) and [comparison runner](tools/compare.ts)
- [Replay validation](src/runReport.ts) and [static packaging](tools/bundleReplay.ts)

## License

[MIT](LICENSE). The web build includes dependency notices in `dist/third-party-licenses.md`.
