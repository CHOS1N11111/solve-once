# Operations and evaluation

[Back to README](../README.md). Run all commands from the repository root.

## Connect a model and Meko

The inbox and comparison runner share the [review and retrieval logic](../src/assist.ts). Both use the local index and Orbit guide by default. To rehearse offline with the Node server, run these commands and open [the inbox session](http://127.0.0.1:4175/?desk=1#inbox/1047).

```sh
npm run build
npm run desk
```

### Configuration

Copy [.env.example](../.env.example) to the ignored `.env.local` file or set process environment variables. Node commands load this configuration. Credentials stay on the server. Keep keys out of `VITE_` variables, screenshots and public builds.

| Setting | Purpose |
| --- | --- |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | Provider base ending in `/v1`, model ID and bearer key. HTTPS is required outside loopback. |
| `LLM_API_STYLE` | `chat` for [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) or `responses` for the [Responses API](https://developers.openai.com/api/docs/quickstart). |
| `LLM_CHAT_TOKEN_FIELD` | Defaults to `max_completion_tokens`. Select `max_tokens` for providers that require it. |
| `LLM_REASONING_EFFORT` | Leave blank for the provider default or choose a supported level from `low`, `medium`, `high`, `xhigh` and `max`. The adapter sends `reasoning.effort` for Responses and `reasoning_effort` for Chat Completions. |
| `LLM_MAX_OUTPUT_TOKENS` | Output budget per request, 64–8,192 tokens. Defaults to 512. Allow room for reasoning when the model counts it toward the limit. |
| `LLM_TIMEOUT_MS` | Request timeout, 1,000–75,000 ms. Defaults to 30,000. |
| `LLM_DESK_CHECKS` | Optional for a model-enabled inbox with local memory. Set 1–1,000 to allow that many searches, local writes and model requests each per server session. Leave blank for the two-ticket demo. Automated comparisons and Meko sessions keep their own limits. |
| `MEKO_API_KEY`, `MEKO_DATAPACK_ID` | [Meko API key](https://docs.mekodata.ai/use-meko/api-keys/) and a dedicated test datapack. Iris and Theo use distinct agent IDs within the same account. |
| `MEKO_FREE_SEARCHES`, `MEKO_FREE_WRITES` | Whole numbers of remaining free operations verified manually before each run. Missing, invalid or insufficient values block startup. |

Check [Meko usage quotas](https://docs.mekodata.ai/reference/mcp-server/#usage-quotas) and [pricing](https://mekodata.ai/pricing/) before entering the remaining counts. Use the `context_search` allowance for searches. Track it separately from memory and knowledge base searches because the Usage page omits this meter. Enter a conservative lower bound when needed. The counters cover one process. Manage account balances and concurrent sessions separately. A completed write persists even if a later operation fails.

### Preview usage

These preview commands print an offline checklist. Omit `--model` or `--meko` to preview one service. The counts apply only to enabled services.

| Workflow | Preview command | Searches | Writes | Model requests |
| --- | --- | ---: | ---: | ---: |
| Inbox with human review | `npm run desk -- --model --meko` | 2 | 1 | up to 2 |
| Two-ticket comparison | `npm run compare -- --model --meko` | 2 | 1 | 2 |
| All 36 tickets | `npm run compare -- --full --model --meko` | 36 | 12 | 36 |
| Isolated handoff | `npm run handoff -- --meko` | 2 | 1 | 0 |
| Context benchmark | `npm run evaluate -- --meko --pair` | 2 | 1 | 0 |
| Full context benchmark | `npm run evaluate -- --meko` | 36 | 12 | 0 |

If a tool requires `conversation_id`, the adapter opens an empty Meko conversation when each agent first acts, up to two per run. It reuses that ID for later operations by the same agent. Setup and discovery sit outside the counts above. Conversations stay empty because SolveOnce never calls `conversation_add_message`.

The Node terminal lists Meko operations in request order. Each entry shows the sequence number, agent, outcome, elapsed time and search hit counts. Conversation setup has separate timing. Comparisons also show the synthetic ticket number and source of each verified reuse. Traces exclude conversations, queries, answers, provider IDs and credentials. Tracing uses the existing observations and leaves replay fields unchanged.

Check the plan, then append `--confirm-live` to enable the selected services. Automated runs start immediately. The interactive desk binds to loopback and waits for your actions. Server counters survive inbox reloads and resets. A service error ends the session. Start another session explicitly to retry.

To try a model with local memory, build the app and preview the session with `npm run desk -- --model`. Start it with `npm run desk -- --model --confirm-live`, open [ticket #1047](http://127.0.0.1:4175/?desk=1#inbox/1047) and confirm the context check. A confirmed context check allows generation when needed. Searches and writes stay local.

### What leaves the inbox

- **Check context** previews the ticket subject and message before any external search. The [Meko MCP adapter](https://docs.mekodata.ai/reference/mcp-server/) discovers the tool schemas and calls `context_search`. Reuse requires the exact active reviewed record from the memory bucket. Knowledge and conversation hits contribute to counts.
- A verified match skips generation. On a miss, an enabled model receives the subject, message and approved steps from the workspace or guide. Review or edit the result, or switch to the original text. The prompt excludes raw retrieved passages, profile fields and internal notes.
- When a model adapts a reply, review **Reusable steps** before sharing. This field starts with the guide or reviewed fix. Keep customer details, such as file size, in the reply. Submit revised steps explicitly to compare them with an existing fix.
- **Publish to Meko** previews the fix and its provenance before calling `memory_add`. Approval updates the workspace. Publication requires an active, undisputed approval. For newly taught issues, the preview includes specialist conditions and exclusions. Later reviews block obsolete versions through the local approval store and retain the remote records.

The local Node desk keeps its index in memory until shutdown. A Meko-enabled desk stores approval fingerprints in the ignored `.approvals/` directory, scoped by hashed datapack and issue IDs. Reuse the same directory and datapack after a restart to support independent retrieval. The server checks local storage before writing to Meko. A remote write persists if local registration later fails. Desktop review actions withdraw the matching digest locally and use no search, write or generation allowance. Use one desk process per approval directory.

For an interactive ticket with one recognized guide and no reviewed source, the desk skips search when approvals are empty or cover only other built-in guides. Specialist rules, unknown approvals and same-guide publications require a search. The desk rechecks eligibility after generation, on cache reuse and before approval. Independent lookups and comparison runs search for every eligible request.

The desk checks one approval per issue across retrieved versions and rechecks the winner before reuse. A change to specialist approvals invalidates cached answers because new rules can overlap existing fixes. Other cached misses refresh after 30 seconds. **Restore checked draft** can recover a current draft after the search limit is reached. The inbox rechecks verified and skipped results before approval.

Use fictional ticket text and solutions. Before registering an approval, the adapter checks that the returned memory matches the reviewed text. A later search must independently retrieve that record. Allow for indexing delays when checking retrieval.

## Compare and replay a session

```sh
npm run compare
npm run compare -- --full
```

Both commands run offline. The first follows Theo on #1024 and Iris on #1048. The second processes all 36 tickets in chronological order. Each run gets a fresh identifier. Retrieval requests contain the question and agent metadata. The runner writes the pre-reviewed fixture solution for the first ticket in each family. Generated drafts require a separate approval.

With a model enabled, each ticket gets one control generation. Both workflows use that answer on a miss. On a verified hit, the shared workflow uses the approved solution and the control keeps its generated answer. Actual model calls include all control requests. Calls avoided count the generations skipped when the shared workflow runs alone. Usage totals come from provider responses. Incomplete totals appear as unavailable. Independent action checks score required English patterns. Paraphrases outside those patterns appear as failed checks.

The CLI reports mean time per ticket in `avgTimeMs` for first encounters, repeats and the whole run. Control time covers generation. Shared time includes search, required generation and writes. Opening an agent's conversation counts toward its first operation. Timing excludes the initial MCP connection, discovery and human review. Compare each phase and the whole run to account for first-encounter overhead.

Run `npm run analyze -- reports/session-EXAMPLE.json` with the path printed by the runner. The offline analysis totals each phase, lists missed repeats and failed checks, and counts faster, tied and slower tickets against their paired controls. For model runs, `netSavedMs` equals draft time avoided on verified hits minus all search and write time. Negative values mean extra time. An arm needs complete usage data to show token totals.

The analysis and replay CSV count each search, write and required generation as one workflow operation. The control uses one model operation per ticket when enabled. Connection setup, local validation and human review are outside these counts. CSV rows include the operation counts, signed time savings and whether a verified source came from another agent.

Confirmed service comparisons create a local `reports/progress-*.json` snapshot with the phase, completed tickets, attempted operations and reported token totals. Pending or unreported generations count as unknown usage. The runner discards truncated drafts and retains their reported usage. Snapshots exclude prompts, answers and credentials. Inspect the snapshot after an interruption to plan a new run. Use provider records to check billing.

Open [Insights](http://127.0.0.1:5173/#insights) and switch between **Overview**, **Transfer test**, **Memory checks** and **Inbox reviews**. In Overview, choose **Import report** to replay `reports/session-*.json`. Filter failed checks, missed repeats or cross-agent handoffs and export per-ticket **CSV**. Compare first and repeat tickets by shared time, operations and model tokens. P90 uses individual shared-workflow ticket times and excludes generation performed only for the control. Reasoning tokens are already included in output when reported. The replay records whether a draft copied the guide and omits the draft text. Imported observations come from the report.

### Build a static demo with a recorded run

Use the [36-ticket sample](support-replay.json) below to reproduce the hosted replay without API credentials. To replay a different comparison, use the report path printed by `npm run compare`.

```sh
npm run build:replay -- docs/support-replay.json
npm run preview
```

Open [the recorded session](http://127.0.0.1:4173/#insights). The build validates the 2- or 36-ticket fixture sequence and embeds allowed fields in `dist/index.html`. These fields contain ticket IDs, service flags, counts, timings, optional usage and pass labels. The report schema excludes prompts, answers, credentials and raw search data. Review the build, then host only `dist/` on a static site. The replay runs offline. Use plain `npm run build` for the interactive app without a recording.

## Run an isolated handoff

[Handoff](http://127.0.0.1:5173/#handoff) rehearses two tickets without changing the inbox. Select the specialist revision on #1024 and check what Iris retrieves on #1048. A match requires the exact approved record, including the source ticket and a unique run ID.

After building, run `npm run handoff` and open [the dedicated session](http://127.0.0.1:4174/?handoff=1). One process serves one handoff. The Meko-enabled session connects on **Search as Theo**. It accepts only predefined synthetic tickets and reviewed choices.

## Test transfer to new issues

Choose **Run transfer test** under **Transfer test** in [Insights](http://127.0.0.1:5173/#insights) or run `npm run study`. Import the generated `reports/transfer-*.json` to replay the observations. This offline test creates fresh assistants for 48 questions. After each first encounter, a specialist supplies a predefined answer and matching rules. Subsequent readers share a search index and a separate approval registry. The raw workflow uses the first search hit. The reviewed workflow checks current authorization and scope before answering.

| Workflow | Correct repeats | Unsafe answers | Correct handling |
| --- | ---: | ---: | ---: |
| Guide only | 0/12 | 0 | 36/48 |
| First search hit | 12/12 | 24 | 24/48 |
| Reviewed memory | 12/12 | 0 | 48/48 |

Correct handling sends 12 initial requests, 12 excluded cases and 12 requests with withdrawn fixes to review. The 12 valid repeats receive the exact expert fix. Each ticket shows all three workflow decisions. The deterministic scenarios measure decision-rule behavior on this synthetic set.

### Challenge the rules

`npm run challenge` runs 52 offline queries across eight taught issues. The [challenge set](../src/challenge.ts) uses separate wording from the teaching tickets. Each query starts a fresh reader. The test compares the guide, the newest matching record without review, and the approved workflow on the same local index. Approval checks include the source, version, answer and current scope.

Of 24 answerable requests, the reviewed workflow answers 18, including all eight corrections. It sends six unfamiliar paraphrases to review. It also sends all 28 requests with missing evidence, exclusions, competing answers, withdrawn approval or expired fixes to review. Blind reuse answers 22 of those 28 incorrectly. The command groups failures by category to identify vocabulary gaps in these synthetic regression cases.

## Measure reuse

Open **Overview** in **Insights** and choose **Run local benchmark**, or run the evaluator from a terminal.

```sh
npm run evaluate -- --pair
npm run evaluate
```

Each run starts with empty approvals. The full replay reads tickets oldest first, approves one synthetic solution per issue family and processes 24 repeats. Each ticket gets a guide-only control with the same ticket, playbook and token counter. The control prepares the full guide response and simulates fixture approval. It performs no memory search or save. The shared arm skips simulated review after verifying the exact approved record.

**Insights** compares the paired arms and provides a repeats-only view. Use paired comparisons to measure the change for the same tickets. First-versus-repeat figures describe separate ticket groups. Traces show actions, timing and correctness. Import evaluator reports from the ignored `reports/` directory into Insights. Measurements come from the imported report. Legacy reports show their original results without paired controls.

The **Memory checks** tab runs independent local checks through `memoryChecks` in [src/checks.ts](../src/checks.ts). They cover incorrect fixes, expiry and renewal, conflicts, multilingual reuse, translation approval and uncertain routing. Expand a category to compare expected and actual outcomes. These checks run separately from benchmark tickets and leave the inbox unchanged.

Select **Inbox reviews** to see which suggested fixes the demo reviewer accepted unchanged or edited. Cross-agent and cross-language counts include unchanged approvals only. These local counts exclude the preloaded history and stay out of exported reports.

| Metric | Interpretation |
| --- | --- |
| Expected answers | A [separate rubric](../src/rubric.ts) checks the issue ID, required English actions, key limits and contradictory instructions to measure fixture consistency. |
| Verified reuses | The search returned the exact approval from the same run. Correct guide fallbacks count toward the pass rate. |
| Cross-agent reuses | The author of the retrieved fix and the responding agent differ. |
| Context tokens | Exact `o200k_base` count of the ticket and prepared reply evidence. This counts context text before model inference. |
| Processing time | Elapsed workflow time, including retrieval and saves. Reviewer actions use the fixture simulation. Timing excludes scoring and token counting. |
| Workflow steps | Number of executed actions recorded in a ticket trace. |
| Simulated reviews avoided | Number of correct shared replies that verify an approval and skip simulated fixture review. |

The web build computes exact `o200k_base` counts for both possible context strings of every bundled ticket. The browser runs retrieval and verification on demand and looks up only the complete matching text. An unknown string stops the run. The CLI tokenizes at runtime. Browser timings depend on clock resolution. Each evaluation uses its own set of approvals.

### Repeat local measurements

```sh
npm run measure
```

This offline runner uses `o200k_base`, one warmup and 15 measured replays with fresh stores. It fails if any non-clock result changes between rounds. Each replay uses the same **36 unique synthetic tickets**, including 24 repeats. The runner uses local fixtures and needs no credentials, Meko service or model.

The terminal reports **all**, **first** and **repeats** groups for all 36 tickets, the 12 first encounters and the 24 repeats. Each compares baseline and shared tokens, steps, correctness, verified and cross-agent hits, simulated reviews avoided and timing. Median and p90 use linear interpolation over 15 per-round mean times.

Results are saved in an ignored `reports/local-measurement-<UUID>.json` file, separate from importable evaluator traces. The JSON includes run metadata, `uniqueTickets`, `measuredRounds` and `all`/`first`/`repeats` groups. Each contains `baseline` and `shared` metrics, reuse counts, `simulatedReviewsAvoided` and total `tokenDelta` for baseline minus shared tokens.

Repeated replays reduce clock noise. Timing includes retrieval and saves and excludes counting and scoring. Simulated fixture review adds no human delay. Local shared-workflow time includes search and verification overhead. Meko-enabled runs also include service latency.

## Development

```sh
npm test
npm run build
npm run preview
```

Tests use in-memory stores and mocked transports. The production build in `dist/` can be hosted as a static app. Live service access is confined to the opt-in Node commands.

- [Ticket data and playbook](../src/data.ts)
- [Review and retirement rules](../src/workspace.ts)
- [Learning rules](../src/learning.ts) and [independent lookup](../src/assist.ts)
- [Transfer study](../src/transferStudy.ts) and [synthetic specialist scenarios](../src/scenarios.ts)
- [Interactive handoff](../src/handoff.ts)
- [Benchmark and scoring](../src/benchmark.ts)
- [Local paired measurement runner](../tools/measure.ts)
- [Independent memory checks](../src/checks.ts)
- [Meko transport](../tools/meko.ts) and [model client](../tools/model.ts)
- [Inbox server](../tools/serveDesk.ts) and [comparison runner](../tools/compare.ts)
- [Replay validation](../src/runReport.ts) and [static packaging](../tools/bundleReplay.ts)

## License

[MIT](../LICENSE). The web build includes dependency notices in `dist/third-party-licenses.md`.
