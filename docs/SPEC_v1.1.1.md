# LiveCart Copilot — Specification v1.1.1 (canonical)

**Status.** Canonical as of 2026-11-27 11:57 America/Los_Angeles. Supersedes v1.1, the v1.1.1 audit deltas, and earlier prototype/QA steers where they conflict. 별오 granted **G0 freeze** the same day (see `G0_APPROVAL.md`). Re-audit may run in parallel with G1.

**Provenance.** This file is a **faithful condensed reconstruction** of Sunwoo’s full spec v1.1.1 as relayed through the dispatching agent at 11:57 PT, merged with the v1.1 contract already captured in `SPEC_v1.1_contract.md` and the G0 audit (AUD-01–AUD-14). The original full source document was **not present** in the workspace or this agent’s inboxes at write time, so wording is condensed rather than verbatim. The sha256 of this file is recorded in `G0_APPROVAL.md`. If the original is supplied later, it replaces this file and the hash is updated.

**Product name.** LiveCart / LiveCart Copilot only. Never ShowCart.

**Hackathon override (explicit, not claimed as in-spec).** The written spec forbids deploy and assumes Postgres plus multi-user auth. This build **keeps the Vercel demo live** and implements the domain behind a **storage adapter** (`localStorage` for the demo, in-memory for tests). Postgres, official auth, and production workspace isolation remain next steps.

Engine version: `livecart-engine-v1.1.1`  
Plan-hash schema: `plan-hash-v1`  
Sample fee rule: `sample-fees-v1` (`SYNTHETIC_TEST_ONLY`, 1000 bps + 30¢ fixed)

---

## 1. Money and fees

- Money is integer cents. Percentage fees are basis points (10% = 1000 bps).
- **Null is never 0.** `other_cost` null (unknown) ≠ 0 (confirmed none).
- Bound inputs: **rate 0–9999 bps**; **each amount 0–10,000,000 cents**. Out of range is rejected, never clamped → `INVALID_INPUT`.
- **Use BigInt internally** for all fee and floor arithmetic, then range-check before converting back.

```
ceilDiv(n, d)       = (n + d - 1) / d     // BigInt, n >= 0, d > 0
percentageFee       = ceilDiv(price * bps, 10000)
fee                 = percentageFee + fixed
BEP                 = ceilDiv((cost + other + fixed) * 10000, 10000 - bps)
```

- Verify BEP: profit(BEP) >= 0, and if BEP > 0 then profit(BEP − 1¢) < 0.
- G1 supports **exactly one percentage component and at most one fixed component**. Any other set → `UNSUPPORTED_RULE` (`TEST-FE-014`).
- Negative fee → `INVALID_INPUT`. Rate ≥ 10000 bps (100%+) → `UNSUPPORTED_RULE` (also outside the 0–9999 bound). Overflow → `INVALID_INPUT`. No BEP in range → `NO_SAFE_FLOOR`.
- Do not assume monotonicity across multiple rounded percentage rules; G1 refuses those rule sets.

### 1.1 FeeRuleVersion and windows

Immutable; identified by id + `content_hash`. Review trail is `FeeRuleReviewEvent` with status `SYNTHETIC_TEST_ONLY`, `UNVERIFIED`, `VERIFIED`, or `REVOKED`.

Applicability uses a **Clock adapter**. Windows are **start-inclusive and end-exclusive**: `effective_from <= t < effective_to` (`null` from = −∞, `null` to = +∞). Checked at plan check, plan verify, session start, and resume, against `scheduled_at` (and `clock.now()` where the spec requires “now”).

**Exactly one** eligible rule must apply at that instant. Zero rules → block (`FEE_RULE_EXPIRED` / `FEE_RULE_NONE`). Two or more → block (`FEE_RULE_AMBIGUOUS`).

### 1.2 EvaluationResult

```
feeStatus:     APPLICABLE | UNKNOWN | EXPIRED | NONE | AMBIGUOUS | UNSUPPORTED | INVALID
floorStatus:   KNOWN | UNKNOWN | INVALID
profitStatus:  PROFITABLE | AT_BREAK_EVEN | BELOW_BREAK_EVEN | UNKNOWN
eligibility:   canCheck, canVerify, canSell, canStartSession, requiresLossConfirm
issues:        { code, message }[]
floor_cents, profit_cents, fee_cents: number | null
```

Loss confirmation is required only when profit is **strictly below BEP**. It uses a **server-issued confirmation id** with a **5-minute TTL**, bound to **price, snapshot, and versions**. At break-even is not a loss. UI must render “At break-even” distinct from profitable.

---

## 2. Entities

Every entity has `workspace_id`. The repository rejects cross-workspace references (`WORKSPACE_MISMATCH`). Future Postgres DDL uses composite FKs `(workspace_id, id)`.

| Entity | Notes |
|---|---|
| Product | Library defaults + `row_version`. Cost/target changes do not propagate to lots unless `sync-cost`. SKU uniqueness is normalized. |
| ShowLot | Per-show `cost_snapshot` (unit), `total_cost`, `other_cost` (null ≠ 0), target, unique `position`, `qty` (positive integer), `excluded`. |
| PlanSnapshot / PlanSnapshotLot | Immutable. |
| PlanCheck | Record of a check: hash, actor, time, issues. |
| ShowSession | Selling session of a show. |
| LotOutcome | `UNIQUE(session_id, show_lot_id)` even after any key expiry. States: `PENDING`, `SOLD`, `SKIPPED`, `SOLD_REVIEW_REQUIRED`, `VOIDED`. |
| SaleRecord | Append-only events (see §3). Stores qty, currency, other-cost snapshot. `confirmed_profit` is null while actual costs/fees are unknown. |
| InventoryMovement | `SALE_DEBIT`, `VOID_RESTORE`, or `MANUAL_ADJUSTMENT`. |
| FeeRuleReviewEvent | Status `SYNTHETIC_TEST_ONLY` \| `UNVERIFIED` \| `VERIFIED` \| `REVOKED`. |
| IdempotencyRecord | No TTL in the MVP. Unique on workspace, user, operation, key. Fingerprint of path + normalized body. |
| AuditEvent | Append-only. |

---

## 3. Sales, inventory, and lot states

| Event | Inventory | Count |
|---|---|---|
| `SALE_RECORDED` | `SALE_DEBIT` | +1 |
| `PRICE_CORRECTED` | none | none |
| `ACTUAL_COST_CONFIRMED` | none | none |
| `SALE_VOIDED` | `VOID_RESTORE` | restores per rule |

Corrections require `current_record_id`, `reason`, `actor`, `expectedOutcomeVersion`.

Lot transitions: `PENDING` → `SOLD` \| `SKIPPED` \| `SOLD_REVIEW_REQUIRED`; `SKIPPED` → `PENDING`; `SOLD` / `SOLD_REVIEW_REQUIRED` → `VOIDED` via `SALE_VOIDED`. **A voided lot never returns to sold.** Observed-exception sales (including below-BEP sales) are **Owner-only**.

---

## 4. Plan hash, states, and sessions

Plan states: `DRAFT`, `CHECKED`, `VERIFIED`, `STALE`. `STALE` cannot go straight to `VERIFIED` (must be checked again). `last_verified_snapshot_id` is stored. A **stale plan cannot start a session**. No-op saves do not bump revision. Product edits outside the show do not affect the hash. Library cost changes do not change `cost_snapshot` unless synced. **Dynamic inventory is excluded from the hash.**

Canonical hash: **SHA-256** of the frozen `plan-hash-v1` serialization (sorted keys, explicit nulls, integer ints, schema version, engine version, show id, currency, lot ids, order, displayed fields, qty, costs, target, excluded, fee rule version id + content hash, **platform**, **scheduled_at**). Inventory is not included.

Session states: `SCHEDULED`, `IN_PROGRESS`, `PAUSED`, `COMPLETED`, `CANCELLED`. `IN_PROGRESS` and `PAUSED` are active. One session per show and one active session per workspace, enforced atomically under the workspace write lock. Mid-show edits require `PAUSED`; sold lots cannot be edited or excluded; re-verify excluding sold quantity from required inventory; apply the new snapshot before resume; a failed apply leaves the session `PAUSED`. Complete requires every pending lot to be explicitly resolved. Cancel is blocked if the session has sales.

---

## 5. Concurrency, idempotency, operations

Writes are **serialized per workspace**. Lock order (frozen for this build, pending any later original-spec clarification): workspace → fee rules → show/plan → products → lots → snapshots/checks → session → outcomes → inventory movements → sale records → idempotency/operations → audit.

Idempotency: same key + same fingerprint replays the first result; same key + different body → 409 `IDEMPOTENCY_CONFLICT`; in-flight duplicate → `REQUEST_IN_PROGRESS`. Result is stored in the same transaction. **No TTL in the MVP.** `GET /operations/{type}/{key}` (domain read; HTTP reserved). Replays blocked after access is revoked. Lot uniqueness is independent of keys.

Save UI: Unsaved, Saving, Saved, Save failed, Save outcome unknown. Never show an unconfirmed sale as saved.

Operations: `sync-cost`, `cancel`, `operations`, `confirm-costs`, synthetic fee-profile reads, plus issue/consume loss-confirmation ids.

---

## 6. Roles and errors

Roles (server-side): Owner, Operator, Viewer. Enforced with a **test auth adapter that cannot be constructed in production**. Shipped UI is Owner-only.

Error codes used in this build: `INVALID_INPUT`, `MISSING_DATA`, `UNKNOWN_FEES`, `UNSUPPORTED_RULE`, `NO_SAFE_FLOOR`, `FEE_RULE_EXPIRED`, `FEE_RULE_NONE`, `FEE_RULE_AMBIGUOUS`, `PLAN_STALE`, `PLAN_NOT_VERIFIED`, `STALE_CANNOT_VERIFY_DIRECTLY`, `SESSION_ACTIVE_EXISTS`, `SHOW_SESSION_EXISTS`, `SESSION_NOT_PAUSED`, `LOT_SOLD_IMMUTABLE`, `LOT_PENDING_UNRESOLVED`, `LOT_VOIDED`, `VOIDED_CANNOT_RESELL`, `CANCEL_BLOCKED_HAS_SALES`, `IDEMPOTENCY_CONFLICT`, `REQUEST_IN_PROGRESS`, `ACCESS_REVOKED`, `OUTCOME_VERSION_CONFLICT`, `WORKSPACE_MISMATCH`, `FORBIDDEN`, `OBSERVED_EXCEPTION_FORBIDDEN`, `LOSS_CONFIRMATION_REQUIRED`, `LOSS_CONFIRMATION_MISMATCH`, `LOSS_CONFIRMATION_EXPIRED`, `DUPLICATE_SKU`, `QTY_INVALID`, `POSITION_CONFLICT`, `SAVE_FAILED`, `SAVE_OUTCOME_UNKNOWN`, `NOT_FOUND`.

---

## 7. Canonical synthetic fixture (별오 hand-verified)

Qty = 1, inventory = 1, other cost = 0, fee = `sample-fees-v1`.

| Lot | Name | Cost | Target | Fee | Floor | Profit | Status |
|---|---|---:|---:|---:|---:|---:|---|
| L01 | Jacket | 28.50 | 59.00 | 6.20 | 32.00 | 24.30 | PROFITABLE |
| L02 | Boots | 52.80 | 55.00 | 5.80 | 59.00 | −3.60 | BELOW_BREAK_EVEN |
| L03 | Tote | null | 29.00 | 3.20 | — | — | UNKNOWN / MISSING_DATA |
| L04 | Knit Polo | 16.70 | 30.00 | 3.30 | 18.89 | 10.00 | PROFITABLE |
| L05 | Vintage Shirt | 20.20 | 35.00 | 3.80 | 22.78 | 11.00 | PROFITABLE |
| L06 | Denim Shorts | 23.70 | 40.00 | 4.30 | 26.67 | 12.00 | PROFITABLE |
| L07 | Classic Blazer | 27.20 | 45.00 | 4.80 | 30.56 | 13.00 | PROFITABLE |
| L08 | Leather Bag | 30.70 | 50.00 | 5.30 | 34.45 | 14.00 | PROFITABLE |
| L09 | Wool Cardigan | 34.20 | 55.00 | 5.80 | 38.34 | 15.00 | PROFITABLE |
| L10 | Vintage Coat | 37.40 | 60.00 | 6.30 | 41.89 | 16.30 | PROFITABLE |

Seed: **8 eligible**, **9 calculable**, subtotal **$112.00**. After the official fixes (Boots target → $59.00, Tote cost → $12.00) the subtotal is **$129.40** (Boots $0.00 at break-even + Tote $13.80). Independently re-derived from the formulas in this file; matches 별오’s hand verification.

Target-margin QA (kept): Boots cost $52.80, 10%+$0.30, 20% margin → price $75.86, profit $15.17.

---

## 8. UI obligations (still in force)

Inline cost/target edits; filter-safe reorder + notice; undo; margin calculator; plan revision + status visible; Show Card safe floor as largest text, session and snapshot ids, sticky CTA, auto-advance with undo, up-next, sold vs unsold; money input normalization (`1,000.00`, `.50`); focus restore; ≥44px targets; semantic tables; CSV import; PDF Show Card; loss confirmation bound to the server-issued id / price / snapshot / versions.

---

## 9. Section 15 — acceptance tests (88 IDs)

Statuses: **PASS**, **FAIL**, **BLOCKED**, or **NOT_RUN**, with evidence. A test that was not run is never a PASS. IDs are prefixed `TEST-`. Tasks are prefixed `TASK-`.

Because the original Section 15 text was not in the workspace, IDs follow the 88-count list already frozen in the v1.1.1 delta (`TEST-FE-001`–`022`, `TEST-ST-001`–`020`, `TEST-TX-001`–`024`, `TEST-SE-001`–`012`, `TEST-UX-001`–`010`), including required sub-cases (Jacket/Boots/Tote, zero-cost BEP, range edges, `UNSUPPORTED_RULE` for FE-014, isolation, Playwright 390px). See `TRACEABILITY.md`.

---

## 10. Next steps (out of scope for this demo)

Auth and production workspace isolation; official platform fee APIs; five-seller usability test; Postgres adapter and composite-FK DDL. Deploy remains a documented hackathon override.
