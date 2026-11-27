# Architecture Decision Records — LiveCart Copilot

Status of ADR-001 through ADR-012: **Accepted**, decided by 별오 on 2026-11-27. These records implement spec v1.1.1 in the hackathon repo. Storage is **adapter-based**; **Postgres is a next step**, not part of this demo.

Product name: LiveCart / LiveCart Copilot only.

---

## ADR-001 — Storage is an adapter; Postgres is a next step

**Context.** Spec v1.1 assumes Postgres and multi-user auth. The hackathon demo must stay offline-capable, Spark-friendly, and deployable on Vercel Hobby.

**Decision.** Domain and application services depend only on a `StorageAdapter` interface (`withTransaction` plus workspace-scoped entity access). Implementations: in-memory (tests), `localStorage` (hosted demo). A Postgres adapter and composite-FK DDL are documented next steps, not shipped.

**Consequences.** Isolation and role tests run against the memory test adapter. Production workspace isolation is not claimed.

---

## ADR-002 — Every entity carries workspace_id (AUD-01)

**Decision.** All persisted entities include `workspace_id`. The repository layer rejects cross-workspace references (`WORKSPACE_MISMATCH`). Future Postgres DDL will use composite foreign keys `(workspace_id, id)`.

---

## ADR-003 — Sale events are append-only and typed (AUD-02)

**Decision.** Sales are events: `SALE_RECORDED`, `PRICE_CORRECTED`, `ACTUAL_COST_CONFIRMED`, `SALE_VOIDED`. Corrections require `current_record_id`, `reason`, `actor`, and `expectedOutcomeVersion`. `confirmed_profit` remains null while actual costs or fees are unknown. Quantity, currency, and other-cost snapshot are stored on the record.

---

## ADR-004 — Active sessions and inventory on mid-show re-verify (AUD-03)

**Decision.** `IN_PROGRESS` and `PAUSED` both count as active. At most one session per show and one active session per workspace, enforced in the same adapter transaction. Mid-show re-verification excludes already-sold quantity from required inventory. Sold outcomes are preserved.

---

## ADR-005 — Lot quantities, costs, positions, and SKUs (AUD-04)

**Decision.** `qty` is a positive integer. Positions in a show are unique. Store unit cost and total cost (`unit * qty`). `other_cost` null (unknown) is distinct from 0. SKU uniqueness is normalized (trim + case-fold).

---

## ADR-006 — G1 fee-rule support is one percentage plus at most one fixed (AUD-05)

**Decision.** The G1 engine accepts only one percentage component and at most one fixed component. Any other rule set returns `UNSUPPORTED_RULE` (this is `TEST-FE-014`). Negative fees are `INVALID_INPUT`. A rate ≥ 100% is `UNSUPPORTED_RULE`. Arithmetic overflow is `INVALID_INPUT`. No legal BEP in range is `NO_SAFE_FLOOR`.

---

## ADR-007 — Fee applicability is checked against scheduled_at (AUD-06)

**Decision.** At plan check, plan verify, session start, and session resume, the selected `FeeRuleVersion` must be applicable at `scheduled_at`. Otherwise the operation fails with `FEE_RULE_EXPIRED`.

---

## ADR-008 — EvaluationResult shape and loss confirmation (AUD-07, AUD-13)

**Decision.** Evaluation returns `floorStatus` (`KNOWN` / `UNKNOWN` / `INVALID`), `profitStatus` (`PROFITABLE` / `AT_BREAK_EVEN` / `BELOW_BREAK_EVEN` / `UNKNOWN`), `eligibility`, and `issues`. Loss confirmation is required only when profit is strictly below BEP, and is bound to the confirmed price and snapshot.

---

## ADR-009 — Plan hash, last_verified_snapshot_id, and stale starts (AUD-08)

**Decision.** Plans store `last_verified_snapshot_id`. A stale plan cannot start a session. The canonical hash serialization is frozen as `plan-hash-v1`: sorted keys, explicit nulls, integers as integers, including platform and `scheduled_at`.

---

## ADR-010 — Mid-show apply and session transitions (AUD-09, AUD-10)

**Decision.** Sold lots cannot be edited or excluded. A failed snapshot apply leaves the session `PAUSED`. Completing a session requires every pending lot to be explicitly resolved. Cancel is blocked when the session already has sales.

---

## ADR-011 — Idempotency, operations, and uniqueness (AUD-11, AUD-12)

**Decision.** Idempotency records are unique on workspace, user, operation, and key, and store a fingerprint of path plus normalized body. Same fingerprint replays; different body is a conflict; an in-flight duplicate returns `REQUEST_IN_PROGRESS`. The result is written in the same transaction. `GET /operations/:id` (domain read) is supported, records have a TTL, and replays are blocked after access is revoked. Lot outcome uniqueness survives key expiry. Application operations include `sync-cost`, `cancel`, `operations`, `confirm-costs`, and synthetic fee-profile reads.

---

## ADR-012 — Roles are server-side; demo UI is Owner-only (AUD-14)

**Decision.** Owner, Operator, and Viewer are enforced in the application layer. Role tests use a test auth adapter that **throws if constructed in production**. The shipped demo UI is Owner-only. Real multi-user authentication is a next step.

