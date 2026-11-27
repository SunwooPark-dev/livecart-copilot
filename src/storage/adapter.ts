import type {
  AuditEvent,
  FeeRuleReviewEvent,
  IdempotencyRecord,
  InventoryMovement,
  LossConfirmation,
  LotOutcome,
  OperationRecord,
  PlanCheck,
  PlanSnapshot,
  Product,
  SaleRecord,
  Show,
  ShowLot,
  ShowSession,
} from "../domain/types";
import type { FeeRuleVersion } from "../domain/fees";

export type WorkspaceData = {
  products: Product[];
  shows: Show[];
  lots: ShowLot[];
  snapshots: PlanSnapshot[];
  sessions: ShowSession[];
  outcomes: LotOutcome[];
  sales: SaleRecord[];
  idempotency: IdempotencyRecord[];
  operations: OperationRecord[];
  audit: AuditEvent[];
  feeProfiles: FeeRuleVersion[];
  planChecks: PlanCheck[];
  feeRuleReviews: FeeRuleReviewEvent[];
  inventoryMovements: InventoryMovement[];
  lossConfirmations: LossConfirmation[];
};

export function emptyData(): WorkspaceData {
  return {
    products: [],
    shows: [],
    lots: [],
    snapshots: [],
    sessions: [],
    outcomes: [],
    sales: [],
    idempotency: [],
    operations: [],
    audit: [],
    feeProfiles: [],
    planChecks: [],
    feeRuleReviews: [],
    inventoryMovements: [],
    lossConfirmations: [],
  };
}

export interface StorageAdapter {
  withTransaction<T>(fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T>;
  load(workspace_id: string): Promise<WorkspaceData>;
  save(workspace_id: string, data: WorkspaceData): Promise<void>;
  /** Test hook: next save throws, used to assert rollback. */
  failNextSave?(reason?: string): void;
  /** Serialize writes for one workspace, following WRITE_LOCK_ORDER. */
  locked<T>(workspace_id: string, fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T>;
}

export function normalizeWorkspace(data: WorkspaceData): WorkspaceData {
  return {
    ...data,
    planChecks: data.planChecks ?? [],
    feeRuleReviews: data.feeRuleReviews ?? [],
    inventoryMovements: data.inventoryMovements ?? [],
    lossConfirmations: data.lossConfirmations ?? [],
  };
}
