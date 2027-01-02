# Workspace walkthrough

Start the walkthrough in the [workspace](https://chos1n11111.github.io/solve-once/#inbox/1047) and see the [README](../README.md) for setup.

## Try the workflow

1. Open [ticket #1047](https://chos1n11111.github.io/solve-once/#inbox/1047). Choose **Check context**. Theo has a guide for Slack notifications. When no eligible approval is available to check, the desk can skip retrieval and use the guide directly.
2. Review or edit the reply. Leave **Save this fix to shared memory** checked and choose **Approve & resolve**. This adds a reviewed version to the browser workspace.
3. Choose **Publish to local index**, read the proposed record and select **Publish fix**. This is a separate, explicit write.
4. Choose **Test a new session**, reload the page and select **Search shared memory**. Iris should retrieve the exact revision from #1047 with a different question. The request contains only a ticket ID, subject, message and agent. The result shows its source, version and expiry.
5. Retire the fix in **Memory**. Repeat the [Slack lookup](https://chos1n11111.github.io/solve-once/#handoff/slack). A search can still find the old record, but the reviewer has withdrawn its approval. The answer stays hidden.

For a handoff in the same workspace, try **Similar ticket #1035** after step 3. Use **Memory matches** in the open inbox or an **open** count in Memory to jump to a pending matching ticket. **Check context** checks the current workspace revision against the search results. The independent lookup above works without supplying that revision.

The static demo stores the inbox, published records and approval fingerprints separately in the current browser. A reload clears usage counters and draft caches. **Reset demo** in the account menu clears local publications and restores the sample inbox. The demo uses a single trusted workspace per origin. Browser storage is editable by anyone with access to the browser.

## Teach an unfamiliar issue

1. Choose **New ticket** (+), load **Board freeze** and create the ticket. Select **Check published fixes** to see the first miss.
2. Choose **Use specialist example**. Review the proposed reply, required conditions and exclusions. Open **Test this fix** to try **Similar request** and **Offline case** before approval or publication. This local preview makes no search or write.
3. Choose **Approve & resolve** and publish the fix to the local index. Select **Test a new session** and search for the paraphrased request. Then select **Offline counterexample** and search again. The second ticket needs a specialist even though it shares the symptoms.

For a different unknown ticket, write the specialist procedure, select **Teach this fix** and choose **Suggest rules**. The local demo extracts terms from the subject. A model-enabled desk can propose synonyms, exclusions and a pair of practice questions after confirmation. This uses one model request with just the subject and message. Suggestions never write memory or supply the solution.

Review the title and 2–5 required conditions. Every line must match the original ticket. Use `|` for alternatives and add up to five exclusions. Use **Test this fix** with your own paraphrase and a near miss before approving. Model-generated examples only illustrate the proposed rules. Remove customer details from the procedure before sharing it. Manual replies stay private by default.

After publication, **Test a new session** can prefill the last matching practice question or a suggested example for the other agent. This shortcut lasts only in the current tab until reload. The question stays out of the URL and the published record. Inspect or edit it before searching. The lookup uses no supplied answer, matching rules or approval ID.

The [independent search](https://chos1n11111.github.io/solve-once/#handoff/lookup) accepts free-form questions and never generates a fallback answer. It checks the exact record, current SHA-256 approval fingerprint, issue scope, language and expiry. Conflicting matches, exclusions and missing approvals lead to review. The local index keeps up to 128 records and five results per search. It removes exact duplicates and gives different issues priority over older revisions of the same fix. Use a fresh browser profile or reset the demo for a clean rehearsal.

Click the **AR** avatar to open the fictional **Alex Rivers** account menu. [Profile](https://chos1n11111.github.io/solve-once/#profile) shows your reviews, active shared solutions and escalations, excluding preloaded sample reviews. Edit the demo name and bio or open **Settings**. Changes stay in this browser without creating an account.

Settings control the **7, 30 or 90 day** lifetime and default sharing for new approvals. Each review can override sharing. Existing expiry dates stay unchanged. Open the demo guide or reset control from the question mark or account menu. Reset restores nine reviewed tickets and seven active fixes.

## Review memory over time

In **Memory**, inspect a fix's source and revision. Report an incorrect fix with a reason to block reuse. Approve a corrected revision to restore reuse. Expired fixes require renewal. Retiring a fix stops reuse and preserves its history.

For a taught specialist fix, choose **Edit exclusions** and test the proposed scope with **Test this fix**. Approving changes withdraws the old version and preserves its original expiry. Publish the revised fix again before independent reuse.

Sharing a different reply for an approved issue pauses both versions. Compare them in Memory and choose which to keep. If neither is correct, withdraw both with a reason and supply a correction. Resolved tickets retain their original replies and source revisions.

## Try another language

The interface is in English. Ticket routing and approved replies support **English, Chinese and Spanish** for the bundled issue families. Choose **New ticket** (+), select the **Chinese** or **Spanish** export preset, and create the ticket to try localized reuse.

Bundled fixes include reviewed translations. After a custom revision, approve each missing translation in Memory before reuse in that language. A corrected translation creates a new revision while retaining the original expiry. Publish again to include the source reply and approved translations in one record. Independent lookup returns the approved English, Chinese or Spanish reply for the requested language. Missing translations require review. Language detection uses deterministic rules and honors common explicit reply-language requests.
