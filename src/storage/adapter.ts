import type {
  AuditEvent,
  IdempotencyRecord,
  LotOutcome,
  OperationRecord,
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
  };
}

export interface StorageAdapter {
  withTransaction<T>(fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T>;
  load(workspace_id: string): Promise<WorkspaceData>;
  save(workspace_id: string, data: WorkspaceData): Promise<void>;
  /** Test hook: next save throws, used to assert rollback. */
  failNextSave?(reason?: string): void;
}
