# G0 approval — LiveCart Copilot spec v1.1.1

**Decision.** 별오 grants **G0 freeze** on specification v1.1.1.

**Date.** 2026-11-27, America/Los_Angeles (freeze recorded 11:59 PT).

## Canonical documents

Two files now travel together. They are not the same document, and one does not silently replace the other.

1. **User's original freeze-candidate message** (verbatim recovery by 별오, 2026-11-27 12:38 PT America/Los_Angeles): `docs/SPEC_v1.1.1_original.md` (also at `design-refs/SPEC_v1.1.1_original.md`).

   This is the user's ~4,000-character summary message titled “G0 개발 명세 보정판”: the v1.1 → v1.1.1 correction table, status block (`FREEZE_CANDIDATE` / `Owner 승인: NOT_GRANTED` at the time of writing), product-definition excerpt, and AUD-01–14 pointers. It is **not** a longer full-length contract.

   SHA-256 (confirmed on copy into `app/docs`):

   ```
   36fc9a6528ef5678076a1c3313cfbd3daf165f48ef583e664fd69558e641e484  SPEC_v1.1.1_original.md
   ```

   The filename and heading keep the words from the recovered message. The shipped product name remains **LiveCart / LiveCart Copilot** only.

2. **Working detail contract** used to implement G1 and later: `docs/SPEC_v1.1.1.md` (also at `design-refs/SPEC_v1.1.1.md`).

   This is a condensed reconstruction written when the verbatim message was not yet available. It holds the detailed entity/state/fee/test contracts actually implemented. It remains the working detail for engineering, unless a later re-audit books a change against this freeze.

   SHA-256:

   ```
   4e25fd00cbd8922156cbcef568d18859575137417a520e2ff876169f4283cd56  SPEC_v1.1.1.md
   ```

**Relationship.** The original message is the recovered user source for the G0 correction and status. The condensed file is the working technical detail expanded from that steer plus prior v1.1 / audit text. Where they address the same point, they are intended to agree; the detailed contracts in the condensed SPEC are what G1 implemented. This freeze still supersedes v1.1 and earlier prototype/QA steers where those conflict.

**Earlier recovery attempt.** At 12:33 PT this executor could not read the parent chat and said the original was unreachable. That is now superseded by 별오's recovery and the hashes above. The original file was not invented here.

**Parallel work.** Re-audit may run in parallel with G1. Domain changes required by a later re-audit must be booked against this freeze, not silently rewritten.

**Hackathon override (explicit).** Keep the Vercel demo deployed. Use the storage adapter (demo: `localStorage` with an in-memory + IndexedDB backup; tests: in-memory), not Postgres. Real auth and production workspace isolation remain next steps.

**Fixture.** The Section 7 canonical ten-lot fixture in the working-detail spec is the only seed for acceptance tests. 별오 hand-verified the $112.00 seed subtotal and the $129.40 post-fix subtotal; the engine must re-derive those figures, not copy labels.
