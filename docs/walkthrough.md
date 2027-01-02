# Workspace walkthrough

Open the [workspace](https://chos1n11111.github.io/solve-once/#inbox/1047) to begin. See the [README](../README.md) for setup.

## Try the workflow

1. Open [ticket #1047](https://chos1n11111.github.io/solve-once/#inbox/1047). Choose **Check context**. Theo has a Slack notification guide. When no eligible approval exists, the desk can skip retrieval and use the guide directly.
2. Review or edit the reply. Leave **Save this fix to shared memory** checked and choose **Approve & resolve**. This adds a reviewed version to the browser workspace.
3. Choose **Publish to local index**, review the proposed record and select **Publish fix** to write it to the index.
4. Choose **Test a new session**, reload the page and select **Search shared memory**. Iris retrieves the exact revision from #1047 for a different question. The request contains the ticket ID, subject, message and agent. The result shows the source, version and expiry.
5. Retire the fix in **Memory**. Repeat the [Slack lookup](https://chos1n11111.github.io/solve-once/#handoff/slack). A search may return the old record. Its withdrawn approval keeps the answer hidden.

After step 3, choose **Similar ticket #1035** for a handoff in the same workspace. Use **Memory matches** in the open inbox or an **open** count in Memory to open a pending matching ticket. **Check context** compares the current workspace revision with the search results. The independent lookup sends the question without that revision.

The static demo stores the inbox, published records and approval fingerprints separately in your browser. Reloading clears usage counters and draft caches. **Reset demo** in the account menu clears local publications and restores the sample inbox. Each origin has one trusted workspace. Anyone with browser access can edit its storage.

## Teach an unfamiliar issue

1. Choose **New ticket** (+), load **Board freeze** and create the ticket. Select **Check published fixes** to see the first miss.
2. Choose **Use specialist example**. Review the proposed reply, required conditions and exclusions. Open **Test this fix** and try **Similar request** and **Offline case** before approval or publication. The preview checks the rules locally without a search or write.
3. Choose **Approve & resolve** and publish the fix to the local index. Select **Test a new session** and search for the paraphrased request. Then select **Offline counterexample** and search again. The second ticket shares the symptoms and needs a specialist because it falls outside the approved scope.

For another unknown ticket, write the specialist procedure, select **Teach this fix** and choose **Suggest rules**. The local demo extracts subject terms. After confirmation, a model-enabled desk can suggest synonyms, exclusions and two practice questions. This uses one model request containing the subject and message. You supply the solution and approve any later memory write.

Review the title and 2–5 required conditions. Every line must match the original ticket. Use `|` for alternatives and add up to five exclusions. Use **Test this fix** with your own paraphrase and a near miss before approving. Model-generated examples illustrate the proposed rules. Remove customer details from the procedure before sharing it. Manual replies stay private by default.

After publication, **Test a new session** can prefill the last matching practice question or a suggested example for the other agent. The current tab keeps this shortcut until reload. Review or edit the question before searching. The question stays out of the URL and published record. The lookup excludes the answer, matching rules and approval ID.

The [independent search](https://chos1n11111.github.io/solve-once/#handoff/lookup) accepts free-form questions and returns verified replies. It checks the exact record, current SHA-256 approval fingerprint, issue scope, language and expiry. Missing verified matches, conflicting matches, exclusions and missing approvals lead to review. The local index keeps up to 128 records and returns up to five results per search. It removes exact duplicates and prioritizes different issues over older revisions of the same fix. Use a fresh browser profile or reset the demo for a clean rehearsal.

Click the **AR** avatar to open the fictional **Alex Rivers** account menu. [Profile](https://chos1n11111.github.io/solve-once/#profile) shows your reviews, active shared solutions and escalations. It excludes preloaded sample reviews. Edit the demo name and bio or open **Settings**. The browser stores these changes locally without creating an account.

Settings set the **7, 30 or 90 day** lifetime and default sharing for new approvals. Override sharing in each review. Existing expiry dates stay unchanged. Open the demo guide or reset control from the question mark or account menu. Reset restores nine reviewed tickets and seven active fixes.

## Review memory over time

In **Memory**, inspect the source and revision of a fix. Report an incorrect fix and give a reason to block reuse. Approve a correction to restore reuse. Renew expired fixes before reuse. Retire a fix to stop reuse and preserve its history.

For a taught specialist fix, choose **Edit exclusions** and test the proposed scope with **Test this fix**. Approving changes withdraws the old version and preserves its original expiry. Publish the revised fix again before independent reuse.

Sharing a different reply for an approved issue pauses both versions. Compare them in Memory and choose which to keep. If neither is correct, withdraw both with a reason and supply a correction. Resolved tickets retain their original replies and source revisions.

## Try another language

The interface uses English. Ticket routing and approved replies support **English, Chinese and Spanish** for bundled issue families. Choose **New ticket** (+), select the **Chinese** or **Spanish** export preset, and create a ticket to try localized reuse.

Bundled fixes include reviewed translations. After a custom revision, approve each missing translation in Memory before reuse in that language. Correcting a translation creates a revision with the original expiry. Publish again to include the source reply and approved translations in one record. Independent lookup returns the approved English, Chinese or Spanish reply in the requested language. Missing translations go to review. Deterministic rules detect language and honor common explicit reply-language requests.
