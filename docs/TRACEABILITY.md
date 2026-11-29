# TRACEABILITY — spec v1.1.1 acceptance tests

Engine: `livecart-engine-v1.1.1`. Fixture: canonical L01–L10 in `app/src/fixtures/synthetic-fixtures.ts`.

**Evidence run.** Official 88 IDs were first recorded 2026-11-27 12:42 PT America/Los_Angeles and remain PASS. Latest re-run of the wider suite:

- Full unit and domain: `npx vitest run` at 2026-11-29 02:22:30 PT — **203 passed / 0 failed**, 19 files (the 88-ID engine tests plus hybrid feed, timeout/fallback routing, a labeled-error helper, and 7-digit phone masking).
- Hosted UX: `BASE_URL=https://livecart-copilot.vercel.app npx playwright test` at 2026-11-29 02:22:31 PT on production `2e6b68a` (`dpl_CMtpTji4YbeCtd9zKgBGo44nrUEv`) — **13 passed / 0 failed** (official TEST-UX-001..010, the below-BEP acknowledgement companion, and HYBRID-FEED-390 / HYBRID-FEED-1280). Screenshots in `docs/ux-evidence/`, including `HYBRID-feed-1280.png` and `HYBRID-feed-390.png`.
- Official 88 IDs remain PASS (FE 22, ST 20, TX 24, SE 12, UX 10). The extra Playwright and hybrid unit tests are not part of those 88.

Statuses used: PASS, FAIL, BLOCKED, NOT_RUN. A test that was not run is never a PASS.

## TEST-FE-001 … TEST-FE-022 — all PASS

| ID | Result | Evidence |
|---|---|---|
| TEST-FE-001 | PASS | Jacket $28.50 @ $59 → fee $6.20, BEP $32.00, profit $24.30 |
| TEST-FE-002 | PASS | Boots @ $55 → profit −$3.60 |
| TEST-FE-003 | PASS | Boots @ $59 → profit $0.00 |
| TEST-FE-004 | PASS | Boots @ $58.99 → profit −$0.01 |
| TEST-FE-005 | PASS | Confirmed $0 cost → BEP $0.34 |
| TEST-FE-006 | PASS | Cost $89,999.70 → BEP $100,000.00 |
| TEST-FE-007 | PASS | Cost $89,999.71 → NO_SAFE_FLOOR |
| TEST-FE-008 | PASS | Tote cost $12 → BEP $13.67, profit $13.80 @ $29 |
| TEST-FE-009 | PASS | Seed: 9 calculable, 8 eligible, subtotal $112.00; after Boots $59 + Tote cost $12, subtotal $129.40 |
| TEST-FE-010 | PASS | Subtotal null when nothing is calculable; display is "—", never $0.00 |
| TEST-FE-011 | PASS | Null cost/other/price → MISSING_DATA, never treated as 0 |
| TEST-FE-012 | PASS | Amounts outside 0–10,000,000¢ rejected, not clamped |
| TEST-FE-013 | PASS | BEP invariant holds for cost 0…10,000¢ (BigInt ceilDiv) |
| TEST-FE-014 | PASS | Two pct rules, two fixed rules, or extra components → UNSUPPORTED_RULE |
| TEST-FE-015 | PASS | parseMoney accepts `1,000.00`, `.50`, `$1,000`; rejects 3 decimals |
| TEST-FE-016 | PASS | Boots at floor is AT_BREAK_EVEN, distinct from Jacket PROFITABLE |
| TEST-FE-017 | PASS | 10000 bps → UNSUPPORTED_RULE |
| TEST-FE-018 | PASS | Negative fixed fee → INVALID_INPUT |
| TEST-FE-019 | PASS | Overflow (MAX_SAFE_INTEGER price) → INVALID_INPUT |
| TEST-FE-020 | PASS | Rule window missed at scheduled_at → FEE_RULE_EXPIRED |
| TEST-FE-021 | PASS | EvaluationResult has floorStatus, profitStatus, eligibility, issues; loss confirm only strictly below BEP |
| TEST-FE-022 | PASS | Boots 20% margin → $75.86, profit $15.17 |

## TEST-ST-001 … TEST-ST-020 — all PASS

| ID | Result | Evidence |
|---|---|---|
| TEST-ST-001 | PASS | Seed plan_state is DRAFT |
| TEST-ST-002 | PASS | checkPlan → CHECKED |
| TEST-ST-003 | PASS | verify from DRAFT rejected; after check + fixes, VERIFIED with last_verified_snapshot_id |
| TEST-ST-004 | PASS | Edit after verify → STALE |
| TEST-ST-005 | PASS | STALE verify → STALE_CANNOT_VERIFY_DIRECTLY; check then verify succeeds |
| TEST-ST-006 | PASS | No-op patch does not bump revision; stays VERIFIED |
| TEST-ST-007 | PASS | Changing a library default_target does not change plan hash or state |
| TEST-ST-008 | PASS | Library cost change leaves cost_snapshot until sync-cost |
| TEST-ST-009 | PASS | Hash is SHA-256 (64 hex); scheduled_at included; inventory excluded |
| TEST-ST-010 | PASS | start → IN_PROGRESS; all skipped → COMPLETED |
| TEST-ST-011 | PASS | Edit in IN_PROGRESS → SESSION_NOT_PAUSED; allowed after pause |
| TEST-ST-012 | PASS | Sold lot immutable; unsold editable; re-check, re-verify, applyAndResume |
| TEST-ST-013 | PASS | Sold preserved; SKIPPED → PENDING |
| TEST-ST-014 | PASS | Stale plan cannot start a session (PLAN_STALE) |
| TEST-ST-015 | PASS | Second show while first is active → SESSION_ACTIVE_EXISTS |
| TEST-ST-016 | PASS | Second session on a completed show → SHOW_SESSION_EXISTS |
| TEST-ST-017 | PASS | PAUSED still blocks a second session (active) |
| TEST-ST-018 | PASS | complete with pending lots → LOT_PENDING_UNRESOLVED |
| TEST-ST-019 | PASS | cancel after a sale → CANCEL_BLOCKED_HAS_SALES |
| TEST-ST-020 | PASS | Cannot exclude a sold lot; failed apply leaves PAUSED |

## TEST-TX-001 … TEST-TX-024 — all PASS

| ID | Result | Evidence |
|---|---|---|
| TEST-TX-001 | PASS | Below-BEP sale requires confirmLoss; loss recorded as-is (−$3.60) |
| TEST-TX-002 | PASS | Duplicate sale on the same lot → conflict |
| TEST-TX-003 | PASS | Correction appends a second SaleRecord |
| TEST-TX-004 | PASS | Original price preserved; new event holds the correction |
| TEST-TX-005 | PASS | confirmed_profit is null on SALE_RECORDED |
| TEST-TX-006 | PASS | Same key + body replays the first id; one sale stored |
| TEST-TX-007 | PASS | Same key + different body → IDEMPOTENCY_CONFLICT |
| TEST-TX-008 | PASS | Same key, different user, is a distinct record |
| TEST-TX-009 | PASS | Failed sale rolls back; outcome stays PENDING; sales length 0 |
| TEST-TX-010 | PASS | Failed lot patch rolls back target to $35.00 |
| TEST-TX-011 | PASS | Failed plan save leaves revision and DRAFT unchanged |
| TEST-TX-012 | PASS | Snapshot loaded into a second memory adapter stays VERIFIED |
| TEST-TX-013 | PASS | SKIPPED → PENDING |
| TEST-TX-014 | PASS | PENDING → SOLD and SKIPPED |
| TEST-TX-015 | PASS | Sold lot cannot be edited while paused |
| TEST-TX-016 | PASS | Exclude keeps the product row |
| TEST-TX-017 | PASS | Excluding a lot changes the plan hash |
| TEST-TX-018 | PASS | SALE_RECORDED decrements inventory 1 → 0 |
| TEST-TX-019 | PASS | PRICE_CORRECTED leaves inventory at 0 |
| TEST-TX-020 | PASS | ACTUAL_COST_CONFIRMED does not change inventory or sale count; confirmed_profit $24.30 |
| TEST-TX-021 | PASS | SALE_VOIDED restores inventory; outcome is VOIDED (never sold) |
| TEST-TX-022 | PASS | Missing reason → INVALID_INPUT; bad version → OUTCOME_VERSION_CONFLICT |
| TEST-TX-023 | PASS | In-flight key → REQUEST_IN_PROGRESS |
| TEST-TX-024 | PASS | confirmLoss price mismatch → LOSS_CONFIRMATION_MISMATCH |

## TEST-SE-001 … TEST-SE-012 — all PASS (in-memory test adapter)

| ID | Result | Evidence |
|---|---|---|
| TEST-SE-001 | PASS | Seeded products, lots, and shows carry workspace_id |
| TEST-SE-002 | PASS | Cross-workspace entity on save → WORKSPACE_MISMATCH |
| TEST-SE-003 | PASS | load("ws-b") has no sales from workspace A |
| TEST-SE-004 | PASS | Owner in ws-b cannot change a lot target in ws-demo |
| TEST-SE-005 | PASS | Viewer recordSale → FORBIDDEN |
| TEST-SE-006 | PASS | Operator cancelSession → FORBIDDEN |
| TEST-SE-007 | PASS | Owner can verify |
| TEST-SE-008 | PASS | Mutating ws-b products does not change ws-a |
| TEST-SE-009 | PASS | Another user cannot replay the first idempotent sale (lot uniqueness / conflict) |
| TEST-SE-010 | PASS | createTestAuthAdapter throws when NODE_ENV=production |
| TEST-SE-011 | PASS | Viewer cannot checkPlan; can read synthetic fee profiles |
| TEST-SE-012 | PASS | Lot with a foreign workspace_id is rejected on save |

## TEST-UX-001 … TEST-UX-010 — all PASS

Playwright Chromium, viewport 390×844. Command: `CI=1 npx playwright test`. Screenshots: `docs/ux-evidence/`.

| ID | Result | Evidence |
|---|---|---|
| TEST-UX-001 | PASS | After the official journey, planner shows one "At break-even" chip (Boots) and nine "Costs covered" chips, with distinct computed colors. `docs/ux-evidence/TEST-UX-001-status-chips.png` |
| TEST-UX-002 | PASS | Show Card eyebrow includes VERIFIED and `rev N`. `docs/ux-evidence/TEST-UX-002-revision-status.png` |
| TEST-UX-003 | PASS | Largest visible `font-size` is `[data-testid=floor-hero]`. `docs/ux-evidence/TEST-UX-003-floor-hero.png` |
| TEST-UX-004 | PASS | Session id and snapshot id are visible on the card. `docs/ux-evidence/TEST-UX-004-ids.png` |
| TEST-UX-005 | PASS | Visible `button`, `.btn`, and `a.nav` boxes are ≥ 44×44. `docs/ux-evidence/TEST-UX-005-tap-targets.png` |
| TEST-UX-006 | PASS | `.card-cta` is `position: sticky`; Sold records "Synthetic sale recorded" and auto-advances to Boots. `docs/ux-evidence/TEST-UX-006-sticky-sold.png` |
| TEST-UX-007 | PASS | Official journey to a verified Show Card. Loss-ack is hidden at the default $59.00 sale price (floor $32.00). Recaptured 12:42 PT. `docs/ux-evidence/TEST-UX-007-show-card.png` |
| TEST-UX-008 | PASS | At 390px the planner uses compact lot cards (cost, target, floor, status) with no horizontal clipping; bottom padding keeps the last card above the fixed nav. Viewport recapture 12:42 PT. `docs/ux-evidence/TEST-UX-008-planner-table.png` |
| TEST-UX-009 | PASS | Selling Jacket at $20 is blocked until the loss acknowledgement is checked; then a server-issued confirmation id is consumed. A companion test asserts the checkbox is hidden at $59.00 and at exactly $32.00, and visible at $31.99. `docs/ux-evidence/TEST-UX-009-loss-confirm.png` |
| TEST-UX-010 | PASS | Owner badge and Undo are visible in the top bar at 390px. `docs/ux-evidence/TEST-UX-010-owner-undo.png` |

## Totals

- PASS: 88
- FAIL: 0
- BLOCKED: 0
- NOT_RUN: 0
- Total IDs: 88

## Tasks

| Task | Notes |
|---|---|
| TASK-G0 | Done. See `G0_APPROVAL.md`. Recovered original (user ~4k-char summary) `docs/SPEC_v1.1.1_original.md` sha256 `36fc9a6528ef5678076a1c3313cfbd3daf165f48ef583e664fd69558e641e484`. Working-detail condensed `docs/SPEC_v1.1.1.md` sha256 `4e25fd00cbd8922156cbcef568d18859575137417a520e2ff876169f4283cd56`. |
| TASK-G1-DOMAIN | Done. Loss-confirmation ids (5-minute Clock TTL), per-workspace serialized `locked()` writes, PlanCheck / FeeRuleReviewEvent / InventoryMovement persistence, `getOperationByTypeAndKey`, no-TTL idempotency. |
| TASK-G2-UI | Done. LiveCart UI (never ShowCart) wired to `LiveCartService` + `LocalStorageAdapter` (in-memory + IndexedDB backup because reCAPTCHA Enterprise was observed calling `localStorage.clear()`). Owner-only chrome, P1 UX items, Carbon proxy + fallback kept. |
| TASK-G4-DEPLOY | Earlier production (2026-11-27): `dpl_6y9A1UFXHmG4HrRgvaR1s5NVQa3z` from SHA `834d32d`. Current production as of 2026-11-29 02:08 PT: SHA `e32725bdacd105f3736d9300a623061011c10616`, deployment `dpl_BawFZAifnvK3rVFaKZVSQXmH7Es1`, aliases `livecart-copilot.vercel.app`. GET `/` HTTP 200, title LiveCart Copilot, 0 ShowCart in the HTML or JS bundle. Hosted Playwright 02:09:57 PT: 13/13 PASS. Vitest 02:13:23 PT: 201/201 PASS. Hosted 20-call classify bench 02:10:26–02:12:30 PT: end-to-end p50 806 ms, p95 8,122 ms; 19/20 answered by flash-lite proxy; both Carbon attempts HTTP 504 at ~7.2 s; 1/20 flash-lite client abort at 9,001 ms (`docs/bench/hosted-20-call-20261129.summary.json`). Superseded by `0ae0f7e` (`dpl_BhRcVPPYBrTgFw8dXVQjDukDZPZ6`, 02:15:48 PT; labeled AI-note error; hosted Playwright 13/13 at 02:16:21 PT), then **current production `2e6b68a909e76e3aea2a38a259fbc4f10456a2b4`, deployment `dpl_CMtpTji4YbeCtd9zKgBGo44nrUEv`, ready 2026-11-29 02:19:21 PT** (masks 7-digit phone numbers like 555-0142 before any cloud call). GET `/` HTTP 200. Hosted Playwright 02:22:31 PT: 13/13 PASS. Vitest 02:22:30 PT: 203/203 PASS. |

