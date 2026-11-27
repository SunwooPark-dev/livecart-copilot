# G0 approval — LiveCart Copilot spec v1.1.1

**Decision.** 별오 grants **G0 freeze** on specification v1.1.1.

**Date.** 2026-11-27, America/Los_Angeles (freeze recorded 11:59 PT).

**Canonical document.** `design-refs/SPEC_v1.1.1.md` is the frozen contract for G1 and later gates. It supersedes v1.1, the earlier v1.1.1 audit-delta writeup, and prior prototype/QA steers where they conflict.

**Document integrity.** The original full source text of Sunwoo’s spec v1.1.1 (sent 11:57 PT) was not available in the workspace or this agent’s inboxes at freeze time. `SPEC_v1.1.1.md` is therefore a **faithful condensed reconstruction**, not a verbatim dump. SHA-256 of the frozen file:

```
4e25fd00cbd8922156cbcef568d18859575137417a520e2ff876169f4283cd56  SPEC_v1.1.1.md
```

If the original document is supplied later, replace the file, re-hash, and note the substitution here. Until then, G1 implements this frozen text.

**Parallel work.** Re-audit may run in parallel with G1. Domain changes required by a later re-audit must be booked against this freeze, not silently rewritten.

**Hackathon override (explicit).** Keep the Vercel demo deployed. Use the storage adapter (demo: `localStorage`; tests: in-memory), not Postgres. Real auth and production workspace isolation remain next steps.

**Fixture.** The Section 7 canonical ten-lot fixture in the frozen spec is the only seed for acceptance tests. 별오 hand-verified the $112.00 seed subtotal and the $129.40 post-fix subtotal; the engine must re-derive those figures, not copy labels.
