# CRM agent entry

Read README.md first. This repository is the owner/admin UI, separate from the public storefront. It is currently documentation-only; no runtime, package scripts or login flow exists yet.

Keep authoritative catalog/order/payment rules and authorization on vieux-fou-server. Use explicit server admin contracts, not direct database access. Never expose customer records, bank secrets or private payment request capabilities publicly. Never infer payment success from browser state.

Before implementation, agree authentication, metrics, order transitions and product-editing scope. Preserve the existing storefront and server contracts. Follow the canonical server launch roadmap rather than copying a second checklist.

## Commit cadence

- Create small, focused commits throughout authorized work: commit each completed, verified logical change before starting the next independent task. Do not accumulate a whole feature batch or thousands of edits into one final commit.
- For a large task, commit after each working, independently reviewable milestone. Keep implementation, its tests and directly related documentation together; do not commit broken intermediate states merely to increase frequency.
- Before each commit, inspect status and the staged diff, and run checks appropriate to that change. Documentation-only changes need formatting, link review and `git diff --check`; they do not require unrelated runtime suites.
- Stage only files belonging to that change. Preserve other uncommitted work and exclude secrets, runtime data and generated artifacts. Use a message describing the concrete result.
- Use the configured owner's author/committer identity (Nazar Kozynets / NazarKozynets), without an agent co-author. Local commits are expected by default for implementation tasks; an explicit no-commit or read-only request takes precedence. Push and merge still require user authorization.
