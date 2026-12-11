# CRM agent entry

Read README.md first. This repository is the owner/admin UI, separate from the public storefront. It is currently documentation-only; no runtime, package scripts or login flow exists yet.

Keep authoritative catalog/order/payment rules and authorization on vieux-fou-server. Use explicit server admin contracts, not direct database access. Never expose customer records, bank secrets or private payment request capabilities publicly. Never infer payment success from browser state.

Before implementation, agree authentication, metrics, order transitions and product-editing scope. Preserve the existing storefront and server contracts. Follow the canonical server launch roadmap rather than copying a second checklist.
