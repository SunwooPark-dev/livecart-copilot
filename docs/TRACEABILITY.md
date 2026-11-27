# TRACEABILITY — spec v1.1.1 acceptance tests

Engine: `livecart-engine-v1.1.1`. Fixture: canonical L01–L10 in `app/src/fixtures/synthetic-fixtures.ts`.

**Evidence run.** 2026-11-27 12:03:45 America/Los_Angeles. Command: `npx vitest run tests/spec-v111-fe.test.ts tests/spec-v111-st-tx-se.test.ts`. Result: **79 passed / 0 failed** (78 Section 15 IDs plus one supporting fee-selection check). Playwright was not installed or run, so all UX IDs are **NOT_RUN**.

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

## TEST-UX-001 … TEST-UX-010 — all NOT_RUN

Playwright at 390px was not executed in this run (Playwright/Chromium not in the app devDependencies; UI is not yet wired to the v1.1.1 domain). These must not be counted as PASS.

| ID | Result | Intended check (not executed) |
|---|---|---|
| TEST-UX-001 | NOT_RUN | At break-even visually distinct from profitable |
| TEST-UX-002 | NOT_RUN | Plan revision and status visible |
| TEST-UX-003 | NOT_RUN | Show Card largest text is the safe floor |
| TEST-UX-004 | NOT_RUN | Session and snapshot ids on the Show Card |
| TEST-UX-005 | NOT_RUN | Tap targets ≥ 44px |
| TEST-UX-006 | NOT_RUN | Sticky CTA; sold vs unsold |
| TEST-UX-007 | NOT_RUN | Core journey at 390px (Boots $59, Tote $12, verify, card) |
| TEST-UX-008 | NOT_RUN | No horizontal overflow / focus restore / semantic tables at 390px |
| TEST-UX-009 | NOT_RUN | Loss confirmation bound to server-issued id, price, snapshot, versions |
| TEST-UX-010 | NOT_RUN | Save states; unconfirmed sale never shown as saved; Owner-only UI |

## Totals

- PASS: 78
- FAIL: 0
- BLOCKED: 0
- NOT_RUN: 10 (all TEST-UX-*)
- Total IDs: 88

## Tasks

| Task | Notes |
|---|---|
| TASK-G0 | Done. Freeze recorded in `G0_APPROVAL.md` (2026-11-27 PT). Condensed canonical spec sha256 `4e25fd00cbd8922156cbcef568d18859575137417a520e2ff876169f4283cd56`. |
| TASK-G1-DOMAIN | In progress / core done: BigInt fees, EvaluationResult, plan/session/sales, memory adapter, SHA-256 hash, roles test adapter. Remaining G1 polish: server-issued loss-confirmation ids with 5-minute TTL, per-workspace write lock queue, PlanCheck / FeeRuleReviewEvent / InventoryMovement persistence, GET /operations/{type}/{key}, no-TTL idempotency cleanup, UI Owner-only wiring. |
| TASK-G2-UI | Not started against this domain. |
| TASK-G4-DEPLOY | Hackathon override stands: previous production demo remains live; this domain work is not deployed yet. |

