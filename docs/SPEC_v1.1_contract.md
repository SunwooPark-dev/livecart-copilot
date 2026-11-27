# LiveCart Copilot — MVP specification contract v1.1 / v1.1.1

Product name: **LiveCart** / **LiveCart Copilot** only. Never ShowCart.

This document is the domain and state contract used for the #BuildHybridAI build. It was captured from Sunwoo’s MVP v1.1 technical spec (2026-11-27 11:47 PT) and the G0 audit adopted as **spec v1.1.1** (11:49 PT). Where v1.1.1 overlaps v1.1 or earlier prototype/QA steers, **v1.1.1 wins**.

Hackathon adaptations (do not pretend the spec already allowed these):

- The spec forbids deploying. The hackathon demo on Vercel **must stay live** (hackathon override).
- The spec uses Postgres and multi-user auth. This repo implements the **domain and state contracts behind a storage adapter**. The hosted demo uses a `localStorage` adapter (optionally a Vercel serverless adapter later). Postgres DDL, real auth, and workspace isolation in production are **documented next steps**.
- An in-memory **test** adapter may be used to satisfy workspace isolation and role tests at the domain/application layer. That adapter must not be constructible in production.

Engine version: `livecart-engine-v1.1.1`  
Plan-hash schema version: `plan-hash-v1`  
Sample fee rule id: `sample-fees-v1` (verification status `SYNTHETIC_TEST_ONLY`)

Independent numeric fixtures live in the app at `src/fixtures/synthetic-fixtures.ts`. Expected values there are hand-derived from the formulas in this contract, not copied from mockup labels.

---

## 1. Money and fees (G1)

- All money is **integer cents**. Fees that are percentages are **basis points** (10% = 1000 bps).
- **Null is never 0.** A missing cost, price, other-cost, or fee component is unknown. It must not be imputed as zero. `other_cost` distinguishes `null` (unknown) from `0` (confirmed none).
- Legal range: **0–10,000,000 cents** inclusive ($0.00–$100,000.00). Out of range is **rejected**, never clamped → `INVALID_INPUT`.
- Integer helpers:

```
ceilDiv(n, d) = floor((n + d - 1) / d)   for integers n >= 0, d > 0
percentageFee = ceilDiv(price_cents * bps, 10000)
fee           = percentageFee + fixed_cents
BEP           = ceilDiv((cost + other + fixed) * 10000, 10000 - bps)
```

- After computing BEP, **verify**: profit(BEP) >= 0 and profit(BEP − 1 cent) < 0. If BEP is 0, only profit(0) >= 0 is required.
- Overflow in intermediate or result integers → `INVALID_INPUT`.
- A computed fee < 0 → `INVALID_INPUT`.
- A rate of 100% or more (`bps >= 10000`) → `UNSUPPORTED_RULE`.
- No BEP inside the legal range → `NO_SAFE_FLOOR`.
- **G1 rule sets (AUD-05 / TEST-FE-014):** support **only one percentage rule plus at most one fixed rule**. Any other set (two percentages, two fixed rules, shipping/packaging components, empty set, etc.) returns `UNSUPPORTED_RULE`. Do not assume monotonicity across multiple rounded percentage rules.

Fee rule applicability is checked against the show’s `scheduled_at` at **check, verify, session start, and resume**. An expired or not-yet-effective rule returns `FEE_RULE_EXPIRED`.

### 1.1 FeeRuleVersion

Immutable. Identified by id + `content_hash`. Fields include `workspace_id`, `currency`, `components`, `effective_from`, `effective_to` (nullable = open), `source`, `effectiveDate`, and `verification_status`:

| Status | Meaning |
|---|---|
| `SYNTHETIC_TEST_ONLY` | Sample / demo rule. Not a platform policy. Default `sample-fees-v1` is this. |
| `UNVERIFIED` | Editable example, not taken from an official page. |
| `VERIFIED` | Taken from a verified official page. Live fees stay examples unless this is set. |

`sample-fees-v1`: one percentage component of **1000 bps** and one fixed component of **30 cents**. Synthetic only.

### 1.2 EvaluationResult (AUD-07)

```
floorStatus:    KNOWN | UNKNOWN | INVALID
profitStatus:   PROFITABLE | AT_BREAK_EVEN | BELOW_BREAK_EVEN | UNKNOWN
eligibility:    canCheck, canVerify, canSell, canStartSession, requiresLossConfirm
issues:         { code, message }[]
floor_cents, profit_cents, fee_cents: number | null
```

Loss confirmation applies **only strictly below BEP** (`profitStatus === BELOW_BREAK_EVEN`). It is bound to the **price and snapshot** being confirmed (AUD-13). At break-even is not a loss.

UI: “At break-even” must look distinct from profitable. Lots that can be verified (profitable or at break-even, all required data present) may be labeled as a group “Costs covered”.

---

## 2. Entities

Every entity carries `workspace_id` (AUD-01). The repository layer **rejects** any reference whose `workspace_id` does not match the parent. Future Postgres DDL uses **composite foreign keys** `(workspace_id, id)`.

| Entity | Contract |
|---|---|
| **Product** | Library defaults (`default_cost`, `default_target`, attributes) and `row_version`. Changing a product cost or default target **does not** propagate to existing show lots unless `sync-cost` (or an explicit sync) is called. SKU uniqueness is **normalized** (trim + case-fold). |
| **ShowLot** | Per-show `cost_snapshot` (unit cost), `total_cost` (unit × qty), `other_cost` (null ≠ 0), `target` price, `position`, `qty` (positive integer), `excluded`. Positions in a show are unique. |
| **PlanSnapshot** / **PlanSnapshotLot** | Immutable snapshots of a verified (or checked) plan. |
| **ShowSession** | A selling session of a show. |
| **LotOutcome** | `UNIQUE(session_id, show_lot_id)` — uniqueness holds even after an idempotency key expires. |
| **SaleRecord** | Append-only sale events. See §3. |
| **IdempotencyRecord** | Unique on `(workspace_id, user_id, operation, key)`. See §6. |
| **AuditEvent** | Append-only audit log. |

---

## 3. Sale events (AUD-02)

| Event | Count | Inventory | Notes |
|---|---|---|---|
| `SALE_RECORDED` | +1 | decrement by qty | First sale of the lot in the session. |
| `PRICE_CORRECTED` | no change | no change | Requires `current_record_id`, `reason`, `actor`, `expectedOutcomeVersion`. |
| `ACTUAL_COST_CONFIRMED` | no change | no change | Same correction preconditions. `confirmed_profit` may be set only after actual costs/fees are known. |
| `SALE_VOIDED` | restores per rule | restores qty | Same correction preconditions. |

`SaleRecord` also stores `qty`, `currency`, and an **other-cost snapshot**. `confirmed_profit` stays **null** while actual costs or actual fees are unknown. Estimated profit may be stored separately and is never presented as confirmed.

Selling strictly below BEP requires `confirmLoss` bound to that **price and snapshot**. The loss is recorded as-is (not rewritten to the floor).

Lot outcome states: `PENDING` → `SOLD` or `SKIPPED`; `SKIPPED` → `PENDING`; a `SOLD` lot is corrected by new events, not silent overwrite.

---

## 4. Plan states and hash (AUD-08)

Plan states: `DRAFT` → `CHECKED` → `VERIFIED`. A real change to hashed content makes a verified plan `STALE`.

- **`STALE` cannot go straight to `VERIFIED`.** It must be checked again (`CHECKED`) and then verified (new snapshot).
- `last_verified_snapshot_id` is retained. A **stale plan cannot start a session**.
- A no-op save does **not** bump `revision` and does not change state.
- Changes to products **outside the show** are ignored by the hash.
- Changing a library cost does **not** change `ShowLot.cost_snapshot` unless synced.

Canonical plan hash serialization is **frozen**:

- schema version `plan-hash-v1`
- sorted keys
- explicit nulls
- integers as integers (no `32.0`)
- includes: `show_id`, `currency`, lot ids, order/position, displayed fields, `qty`, costs (`cost_snapshot`, `other_cost`, `total_cost`), target, `excluded`, fee rule version id + content hash, engine version, **platform**, **scheduled_at**

---

## 5. Session and mid-show transitions (AUD-03, AUD-09, AUD-10)

Session states: `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `PAUSED`, `CANCELLED`.

- `IN_PROGRESS` and `PAUSED` are **active**.
- **One session per show** and **one active session per workspace**, enforced atomically.
- Editing during a live session requires `PAUSED`. Only **unsold** (not `SOLD`) lots can be edited or excluded. Sold outcomes are preserved.
- After a mid-show edit the plan must be **re-checked and re-verified**, and the new snapshot **applied**, before resume. Re-verify mid-show **excludes sold quantity** from required inventory.
- A **failed apply keeps the session `PAUSED`.**
- **Complete** requires every pending lot to be **explicitly** resolved (`SOLD` or `SKIPPED`).
- **Cancel is blocked** for a session that has sales.

---

## 6. Idempotency, save UI, operations (AUD-11, AUD-13)

- Key is scoped to **workspace + user + operation + key**.
- The record stores a fingerprint of **path + normalized body**.
- Same key and same fingerprint: replay the first result.
- Same key and a different body: **409** conflict.
- A duplicate while the first is in flight: `REQUEST_IN_PROGRESS`.
- The result is stored in the **same transaction** as the business write.
- `GET /operations/:id` (domain operation read; HTTP path reserved).
- Records have a **TTL**. Replays are blocked after access is revoked.
- Lot uniqueness (`UNIQUE(session_id, show_lot_id)`) holds even after the key expires.

Save UI states: `Unsaved`, `Saving`, `Saved`, `Save failed`, `Save outcome unknown`. Never show an unconfirmed sale as saved.

Added application operations (AUD-12): `sync-cost`, `cancel`, `operations`, `confirm-costs`, and **fee-profile reads** (synthetic profiles only in this build).

---

## 7. Auth and roles (AUD-14)

Server-side roles: **Owner**, **Operator**, **Viewer**. Enforced in the domain/application layer with a **test adapter that cannot be constructed in production**. The shipped UI is **Owner-only** (single-operator demo). Real multi-user auth is a next step.

---

## 8. Error codes (AUD-13)

`INVALID_INPUT`, `MISSING_DATA`, `UNKNOWN_FEES`, `UNSUPPORTED_RULE`, `NO_SAFE_FLOOR`, `FEE_RULE_EXPIRED`, `PLAN_STALE`, `PLAN_NOT_VERIFIED`, `STALE_CANNOT_VERIFY_DIRECTLY`, `SESSION_ACTIVE_EXISTS`, `SHOW_SESSION_EXISTS`, `SESSION_NOT_PAUSED`, `LOT_SOLD_IMMUTABLE`, `LOT_PENDING_UNRESOLVED`, `CANCEL_BLOCKED_HAS_SALES`, `IDEMPOTENCY_CONFLICT`, `REQUEST_IN_PROGRESS`, `ACCESS_REVOKED`, `OUTCOME_VERSION_CONFLICT`, `WORKSPACE_MISMATCH`, `FORBIDDEN`, `LOSS_CONFIRMATION_REQUIRED`, `LOSS_CONFIRMATION_MISMATCH`, `DUPLICATE_SKU`, `QTY_INVALID`, `POSITION_CONFLICT`, `SAVE_FAILED`, `SAVE_OUTCOME_UNKNOWN`.

---

## 9. Storage adapter

```
StorageAdapter
  withTransaction(fn)
  // all reads/writes take workspace_id and enforce it
```

Implementations: `MemoryAdapter` (tests, including isolation and roles), `LocalStorageAdapter` (demo). Postgres adapter: next step, with composite FKs.

---

## 10. UI obligations (kept from v1.1 + earlier QA)

- Inline editing of cost and target in Products and Planner.
- Reordering with a filter on must not swap hidden items; notice shown.
- Undo.
- Target-margin price calculator. Boots: cost $52.80, 10% + $0.30, 20% margin → price **$75.86**, profit **$15.17**.
- Show plan revision and status. “At break-even” distinct from profitable.
- Show Card: biggest text is the **safe floor**; show session and snapshot ids; sticky bottom CTA; auto-advance with undo; up-next preview; sold vs unsold.
- Normalize money input (`1,000.00`, `.50`).
- Restore focus after edit; tap targets ≥ 44px; semantic tables.
- CSV import (library; no SKU overwrite) and PDF Show Card.
- Loss confirmation bound to price and snapshot.

---

## 11. Out of scope / next steps

- Auth and workspace isolation in production (Postgres + real accounts).
- Official platform fee APIs (live fees remain synthetic examples unless `VERIFIED`).
- Five-seller usability test.
- Deploy is forbidden by the written spec and **overridden** for this hackathon so the Vercel demo stays live.

---

## 12. Acceptance tests

Test IDs are prefixed `TEST-`. Task IDs are prefixed `TASK-`. See `TRACEABILITY.md` in this folder and `docs/TRACEABILITY.md` in the app. A test that was not run is **NOT RUN** and must never be reported as PASS.

Total: **88** tests (`TEST-FE-001`–`022`, `TEST-ST-001`–`020`, `TEST-TX-001`–`024`, `TEST-SE-001`–`012`, `TEST-UX-001`–`010`).

`TEST-FE-014` expects `UNSUPPORTED_RULE` (disallowed G1 rule set).

---

## 13. Spec v1.1.1 delta (G0 audit, 11:49 PT)

Adopted recommendations AUD-01 through AUD-14. Summary:

| ID | Decision |
|---|---|
| AUD-01 | Every entity has `workspace_id`. Repo enforces matching workspace on all references. Postgres DDL will use composite FKs. |
| AUD-02 | Sale events: `SALE_RECORDED`, `PRICE_CORRECTED`, `ACTUAL_COST_CONFIRMED`, `SALE_VOIDED`. Corrections require `current_record_id`, `reason`, `actor`, `expectedOutcomeVersion`. SaleRecord stores qty, currency, other-cost snapshot. `confirmed_profit` is null while actual costs are unknown. |
| AUD-03 | `IN_PROGRESS` and `PAUSED` are active. One session per show and one active session per workspace, atomically. Mid-show re-verify excludes sold quantity from required inventory. |
| AUD-04 | Qty is a positive integer; positions unique; store unit cost and total cost; null ≠ 0 for other cost; SKU uniqueness is normalized. |
| AUD-05 | G1: one pct rule + at most one fixed rule; else `UNSUPPORTED_RULE`. Negative fee `INVALID_INPUT`; rate ≥ 100% `UNSUPPORTED_RULE`; overflow `INVALID_INPUT`; no BEP in range `NO_SAFE_FLOOR`. |
| AUD-06 | Check fee applicability against `scheduled_at` at check, verify, session start, and resume. Expired → `FEE_RULE_EXPIRED`. |
| AUD-07 | `EvaluationResult` has `floorStatus`, `profitStatus`, `eligibility`, `issues`. Loss confirmation only strictly below BEP. |
| AUD-08 | Use `last_verified_snapshot_id`. Stale plan cannot start a session. Frozen canonical hash (sorted keys, explicit nulls, integer ints, schema version) includes platform and `scheduled_at`. |
| AUD-09 | Mid-show table: sold lots cannot be edited or excluded; failed apply keeps session `PAUSED`. |
| AUD-10 | Transition table: complete requires every pending lot explicitly resolved; cancel blocked if the session has sales. |
| AUD-11 | Idempotency unique; fingerprint of path + normalized body; in-flight duplicate → `REQUEST_IN_PROGRESS`; store result in the same transaction; `GET /operations/:id`; TTL; block replay after access revoked; lot uniqueness survives key expiry. |
| AUD-12 | Add `sync-cost`, `cancel`, `operations`, `confirm-costs`, and synthetic fee-profile reads. |
| AUD-13 | Error codes and UI behaviors in §§8 and 10; loss confirmation bound to price and snapshot. |
| AUD-14 | Owner, Operator, Viewer enforced server-side via a non-production test adapter. Shipped UI is Owner-only. |

ADRs ADR-001–ADR-012 (decided by 별오) are in `ADR.md`. Storage is adapter-based; Postgres is a next step.
