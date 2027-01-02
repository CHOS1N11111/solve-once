# SolveOnce

A support team should be able to use a correction from yesterday's ticket without repeating yesterday's investigation. SolveOnce lets a reviewer approve a fix, shows which ticket taught it, and checks that another agent can retrieve the same revision.

Built for [ContextCon · Agentic Support](https://www.hackerearth.com/lp/challenges/contextcon). Orbit, the product in the demo, is fictional. The inbox contains 36 synthetic tickets across 12 issue families. A separate 48-ticket transfer test covers 12 more issues outside the guide.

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
4. Choose **Test a new session**, reload the page and select **Search shared memory**. Iris should retrieve the exact revision from #1047 with a different question. The request contains only a ticket ID, subject, message and agent. The result shows its source, version and expiry.
5. Retire the fix in **Memory**. Repeat the [Slack lookup](http://127.0.0.1:5173/#handoff/slack). A search can still find the old record, but the reviewer has withdrawn its approval. The answer stays hidden.

For a handoff in the same workspace, try **Similar ticket #1035** after step 3. Use **Memory matches** in the open inbox or an **open** count in Memory to jump to a pending matching ticket. **Check context** checks the current workspace revision against the search results. The independent lookup above works without supplying that revision.

The static demo stores the inbox, published records and approval fingerprints separately in the current browser. A reload clears usage counters and draft caches. **Reset demo** in the account menu clears local publications and restores the sample inbox. The demo uses a single trusted workspace per origin. Browser storage is editable by anyone with access to the browser.

### Teach an unfamiliar issue

1. Choose **New ticket** (+), load **Board freeze** and create the ticket. Select **Check published fixes** to see the first miss.
2. Choose **Use specialist example**. Review the proposed reply, required conditions and exclusions. Open **Test this fix** to try **Similar request** and **Offline case** before approval or publication. This local preview makes no search or write.
3. Choose **Approve & resolve** and publish the fix to the local index. Select **Test a new session** and search for the paraphrased request. Then select **Offline counterexample** and search again. The second ticket needs a specialist even though it shares the symptoms.

For a different unknown ticket, write the specialist procedure, select **Teach this fix** and choose **Suggest rules**. The local demo extracts terms from the subject. A model-enabled desk can propose synonyms, exclusions and a pair of practice questions after confirmation. This uses one model request with just the subject and message. Suggestions never write memory or supply the solution.

Review the title and 2–5 required conditions. Every line must match the original ticket. Use `|` for alternatives and add up to five exclusions. Use **Test this fix** with your own paraphrase and a near miss before approving. Model-generated examples only illustrate the proposed rules. Remove customer details from the procedure before sharing it. Manual replies stay private by default.

After publication, **Test a new session** can prefill the last matching practice question or a suggested example for the other agent. This shortcut lasts only in the current tab until reload. The question stays out of the URL and the published record. Inspect or edit it before searching. The lookup uses no supplied answer, matching rules or approval ID.

The [independent search](http://127.0.0.1:5173/#handoff/lookup) accepts free-form questions and never generates a fallback answer. It checks the exact record, current SHA-256 approval fingerprint, issue scope, language and expiry. Conflicting matches, exclusions and missing approvals lead to review. The local index keeps up to 128 records and five results per search. It removes exact duplicates and gives different issues priority over older revisions of the same fix. Use a fresh browser profile or reset the demo for a clean rehearsal.

Click the **AR** avatar to open the fictional **Alex Rivers** account menu. [Profile](http://127.0.0.1:5173/#profile) shows your reviews, active shared solutions and escalations, excluding preloaded sample reviews. Edit the demo name and bio or open **Settings**. Changes stay in this browser without creating an account.

Settings control the **7, 30 or 90 day** lifetime and default sharing for new approvals. Each review can override sharing. Existing expiry dates stay unchanged. Open the demo guide or reset control from the question mark or account menu. Reset restores nine reviewed tickets and seven active fixes.

### Review memory over time

In **Memory**, inspect a fix's source and revision. Report an incorrect fix with a reason to block reuse. Approve a corrected revision to restore reuse. Expired fixes require renewal. Retiring a fix stops reuse and preserves its history.

For a taught specialist fix, choose **Edit exclusions** and test the proposed scope with **Test this fix**. Approving changes withdraws the old version and preserves its original expiry. Publish the revised fix again before independent reuse.

Sharing a different reply for an approved issue pauses both versions. Compare them in Memory and choose which to keep. If neither is correct, withdraw both with a reason and supply a correction. Resolved tickets retain their original replies and source revisions.

### Try another language

The interface is in English. Ticket routing and approved replies support **English, Chinese and Spanish** for the bundled issue families. Choose **New ticket** (+), select the **Chinese** or **Spanish** export preset, and create the ticket to try localized reuse.

Bundled fixes include reviewed translations. After a custom revision, approve each missing translation in Memory before reuse in that language. A corrected translation creates a new revision while retaining the original expiry. Publish again to include the source reply and approved translations in one record. Independent lookup returns the approved English, Chinese or Spanish reply for the requested language. Missing translations require review. Language detection uses deterministic rules and honors common explicit reply-language requests.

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
| `LLM_CHAT_TOKEN_FIELD` | Defaults to `max_completion_tokens`. Select `max_tokens` for providers that require it. |
| `LLM_REASONING_EFFORT` | Leave blank for the provider default or choose a supported level from `low`, `medium`, `high`, `xhigh` and `max`. The adapter sends `reasoning.effort` for Responses and `reasoning_effort` for Chat Completions. |
| `LLM_MAX_OUTPUT_TOKENS` | Output budget per request, 64–8,192 tokens. Defaults to 512. Allow room for reasoning when the model counts it toward the limit. |
| `LLM_TIMEOUT_MS` | Request timeout, 1,000–75,000 ms. Defaults to 30,000. |
| `LLM_DESK_CHECKS` | Optional for a model-enabled inbox with local memory. Set 1–1,000 to allow that many searches, local writes and model requests each per server session. Leave blank for the two-ticket demo. Automated comparisons and Meko sessions keep their own limits. |
| `MEKO_API_KEY`, `MEKO_DATAPACK_ID` | [Meko API key](https://docs.mekodata.ai/use-meko/api-keys/) and a dedicated test datapack. Iris and Theo use distinct agent IDs within the same account. |
| `MEKO_FREE_SEARCHES`, `MEKO_FREE_WRITES` | Whole numbers of remaining free operations verified manually before each run. Missing, invalid or insufficient values block startup. |

Check [Meko usage quotas](https://docs.mekodata.ai/reference/mcp-server/#usage-quotas) and [pricing](https://mekodata.ai/pricing/) before entering these counts. Use the remaining `context_search` allowance for searches. The Usage page omits that meter. Track those calls separately from memory and knowledge base searches, and use a conservative lower bound if needed. These limits apply to one process and cannot reserve an account balance or track concurrent sessions. A completed write can persist if a later operation fails.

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

If a tool requires `conversation_id`, the adapter opens one empty Meko conversation per active agent on first use, up to two per run. It reuses that ID for the agent's later operations. Setup and discovery are separate from the counts above. SolveOnce never calls `conversation_add_message`.

The Node terminal shows each Meko operation in request order by sequence number, with the agent, outcome, elapsed time and search hit counts. Conversation setup has its own timing. The comparison also shows the synthetic ticket number and the source of each verified reuse. Traces omit conversations, queries, answers, provider IDs and credentials. They add no requests or fields to the replay.

After checking the plan, append `--confirm-live` to the chosen command to enable the requested services. Automated runs start immediately. The interactive desk binds to loopback and waits for explicit actions. Reloading or resetting the inbox leaves server counters intact. Service errors stop a session without an automatic retry.

To try a model with local memory, build the app and preview the session with `npm run desk -- --model`. Start it with `npm run desk -- --model --confirm-live`, open [ticket #1047](http://127.0.0.1:4175/?desk=1#inbox/1047) and confirm the context check. Opening the page alone makes no model request. Searches and writes stay local.

### What leaves the inbox

- **Check context** previews the ticket subject and message before any external search. The [Meko MCP adapter](https://docs.mekodata.ai/reference/mcp-server/) discovers the tool schemas and calls `context_search`. Only the exact, active reviewed record in the memory bucket qualifies for reuse. Knowledge and conversation hits contribute counts only.
- A verified match skips generation. On a miss, an enabled model receives the subject, message and approved steps from the workspace or guide. Review the result, switch to the original text or edit it. Raw retrieved passages, profile fields and internal notes stay out of the prompt.
- When a model adapts the reply, review **Reusable steps** separately before sharing. The field starts with the guide or reviewed fix. Keep details such as a customer's file size in the reply. A personalized reply leaves an existing fix unchanged unless you explicitly submit revised steps for comparison.
- **Publish to Meko** previews the fix and its provenance before calling `memory_add`. Approval alone only updates the workspace. Expired, disputed and withdrawn fixes cannot be published. The preview includes specialist conditions and exclusions for newly taught issues. Later reviews block obsolete versions through the local approval store without deleting remote records.

The local Node desk keeps its index in memory until shutdown. A Meko-enabled desk stores approval fingerprints under the ignored `.approvals/` directory, scoped by hashed datapack and issue IDs. After a restart it needs the same approval directory and datapack for independent retrieval. The server checks local storage before writing to Meko. A successful remote write can still outlive a failed local registration. Desktop review actions withdraw only the matching digest and consume no search, write or generation allowance. Use one desk process per approval directory.

For an interactive ticket with one recognized guide and no reviewed source, the desk skips search if approvals are empty or cover only other built-in guides. Any specialist rule, unknown approval or same-guide publication keeps the search active. The desk rechecks eligibility after generation, on cache reuse and before approval. Independent lookups and comparison runs still search for every eligible request.

The desk checks one approval per issue across retrieved versions and rechecks the winner before reuse. A change to specialist approvals invalidates cached answers because new rules can overlap existing fixes. Other cached misses refresh after 30 seconds. **Restore checked draft** can recover a current draft after the search limit is reached. The inbox rechecks verified and skipped results before approval.

Use fictional ticket text and solutions. The adapter checks that a returned memory matches the reviewed text before registering the approval. A later search must retrieve the same record independently. Indexing delays can still cause a miss.

## Compare and replay a session

```sh
npm run compare
npm run compare -- --full
```

Both commands above are offline. The first follows Theo on #1024 and Iris on #1048. The second processes all 36 tickets in chronological order. Each run has a fresh identifier. Retrieval requests carry only the question and agent metadata. Only the pre-reviewed fixture solution for the first ticket in each family is written. Generated drafts never become automatic approvals.

When a model is enabled, each ticket gets exactly one generation for the control. On a miss both workflows use that answer. On a verified hit the shared workflow uses the approved solution, and the generation belongs solely to the control. Actual model calls include those control requests. Calls avoided describe the difference if only the shared workflow ran. Usage totals come from provider responses and appear as unavailable when incomplete. The independent English action checks can reject valid paraphrases.

The CLI reports mean time per ticket in `avgTimeMs` for first encounters, repeats and the whole run. Control time covers generation. Shared time includes search, any required generation and writes. Opening an agent's conversation counts toward its first operation. Initial MCP connection, discovery and human review are excluded. A faster repeat can coincide with a slower overall run.

Run `npm run analyze -- reports/session-EXAMPLE.json` on a saved comparison to inspect it offline. Use the file printed by the runner. The output totals each phase, lists missed repeats and failed checks, and counts faster, tied and slower tickets against their own controls. For model runs, `netSavedMs` subtracts every search and write from the draft time avoided on verified hits. Negative values mean extra time. Token totals are omitted for any arm with missing usage.

The analysis and replay CSV count each search, write and required generation as one workflow operation. The control uses one model operation per ticket when enabled. Connection setup, local validation and human review are outside these counts. CSV rows include the operation counts, signed time savings and whether a verified source came from another agent.

Confirmed service comparisons create a local `reports/progress-*.json` snapshot. It records phase, completed tickets, attempted operations and reported token totals. A pending or unreported generation counts as unknown usage. A truncated draft is discarded, but its reported usage still counts. The snapshot excludes prompts, answers and credentials. Inspect it after an interruption before planning another run. It cannot resume an interrupted run or determine provider billing.

Open [Insights](http://127.0.0.1:5173/#insights) and switch between **Overview**, **Transfer test**, **Memory checks** and **Inbox reviews**. In Overview, choose **Import report** to replay `reports/session-*.json`. Filter failed checks, missed repeats or cross-agent handoffs and export per-ticket **CSV**. Compare first and repeat tickets by shared time, operations and model tokens. P90 uses individual shared-workflow ticket times and excludes generation performed only for the control. Reasoning tokens are already included in output when reported. The replay can show whether a draft copied the guide without storing its text. Imported data is self-reported.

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

## Test transfer to new issues

Choose **Run transfer test** under **Transfer test** in [Insights](http://127.0.0.1:5173/#insights) or run `npm run study`. Import the resulting `reports/transfer-*.json` to replay its saved observations. This offline test creates fresh assistants for 48 questions. A specialist supplies a predefined answer and matching rules after each first encounter. Subsequent readers share a search index and a separate approval registry. The raw workflow uses the first search hit from the same index. The reviewed workflow checks the current authorization and scope before answering.

| Workflow | Correct repeats | Unsafe answers | Correct handling |
| --- | ---: | ---: | ---: |
| Guide only | 0/12 | 0 | 36/48 |
| First search hit | 12/12 | 24 | 24/48 |
| Reviewed memory | 12/12 | 0 | 48/48 |

Correct handling includes sending 12 initial requests, 12 excluded cases and 12 requests with withdrawn fixes to review. Only the 12 valid repeats should receive the exact expert fix. Each ticket in the UI shows all three decisions. These are designed, deterministic scenarios. They test the decision rules and provide no estimate of real ticket accuracy, model quality or cost savings.

### Challenge the rules

`npm run challenge` runs 52 offline queries across eight taught issues. The [challenge set](src/challenge.ts) uses separate wording from the teaching tickets. Each query starts a fresh reader. The test compares the guide, the newest matching record without review, and the approved workflow on the same local index. Approval checks include the source, version, answer and current scope.

Of 24 answerable requests, the reviewed workflow answers 18, including all eight corrections. It holds six unfamiliar paraphrases for review. It also holds all 28 requests with missing evidence, exclusions, competing answers, withdrawn approval or expired fixes. Blind reuse answers 22 of those 28 incorrectly. The command lists failures by category so missing vocabulary stays visible. These synthetic regression results do not estimate production accuracy.

## Measure reuse

Open **Overview** in **Insights** and choose **Run local benchmark**, or run the evaluator from a terminal.

```sh
npm run evaluate -- --pair
npm run evaluate
```

Each run starts with an empty set of approvals. The full replay reads the oldest tickets first, approves one synthetic solution per issue family and processes 24 repeats. Every ticket also gets an independent guide-only control using the same ticket, playbook and token counter, without a memory search or save. The control prepares the full guide response and simulates fixture approval. The shared arm can skip that simulated review only after verifying the exact approved record.

**Insights** compares the paired arms, including a repeats-only view. First-versus-repeat figures describe different ticket groups and do not measure paired improvement. Traces show actions, timing and correctness. Evaluator reports go into the ignored `reports/` directory and can be imported into Insights. Imported measurements are self-reported. Legacy reports without controls remain viewable without paired comparisons.

The **Memory checks** tab runs independent local checks through `memoryChecks` in [src/checks.ts](src/checks.ts). They cover incorrect fixes, expiry and renewal, conflicts, multilingual reuse, translation approval and uncertain routing. Expand a category to see expected and actual outcomes. These checks do not count as benchmark tickets or change your inbox.

Select **Inbox reviews** to see which suggested fixes the demo reviewer accepted unchanged or edited. Cross-agent and cross-language counts include unchanged approvals only. These local counts exclude the preloaded history and stay out of exported reports.

| Metric | Interpretation |
| --- | --- |
| Expected answers | Scoring checks the issue ID, required English actions, key limits and contradictory instructions using a [separate rubric](src/rubric.ts). This measures fixture consistency and cannot establish model quality. |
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
- [Learning rules](src/learning.ts) and [independent lookup](src/assist.ts)
- [Transfer study](src/transferStudy.ts) and [synthetic specialist scenarios](src/scenarios.ts)
- [Interactive handoff](src/handoff.ts)
- [Benchmark and scoring](src/benchmark.ts)
- [Local paired measurement runner](tools/measure.ts)
- [Independent memory checks](src/checks.ts)
- [Meko transport](tools/meko.ts) and [model client](tools/model.ts)
- [Inbox server](tools/serveDesk.ts) and [comparison runner](tools/compare.ts)
- [Replay validation](src/runReport.ts) and [static packaging](tools/bundleReplay.ts)

## License

[MIT](LICENSE). The web build includes dependency notices in `dist/third-party-licenses.md`.
