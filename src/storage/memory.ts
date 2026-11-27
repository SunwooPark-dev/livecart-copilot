import { DomainError, ErrorCode } from "../domain/errors";
import type { WorkspaceData } from "./adapter";
import { emptyData, normalizeWorkspace, type StorageAdapter } from "./adapter";

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryAdapter implements StorageAdapter {
  private readonly spaces = new Map<string, WorkspaceData>();
  private pendingFail: string | null = null;
  private readonly tails = new Map<string, Promise<void>>();


  async withTransaction<T>(fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T> {
    const snapshot = clone(this.spaces);
    try {
      return await fn(this);
    } catch (error) {
      this.spaces.clear();
      for (const [key, value] of snapshot) this.spaces.set(key, value);
      throw error;
    }
  }

  async load(workspace_id: string): Promise<WorkspaceData> {
    const data = this.spaces.get(workspace_id);
    return data ? normalizeWorkspace(clone(data)) : emptyData();
  }

  async save(workspace_id: string, data: WorkspaceData): Promise<void> {
    if (this.pendingFail) {
      const reason = this.pendingFail;
      this.pendingFail = null;
      throw new DomainError(ErrorCode.SAVE_FAILED, reason);
    }
    assertWorkspace(workspace_id, data);
    this.spaces.set(workspace_id, clone(data));
  }

  failNextSave(reason = "simulated save failure"): void {
    this.pendingFail = reason;
  }

  async locked<T>(workspace_id: string, fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(workspace_id) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(workspace_id, prev.then(() => gate));
    await prev;
    try {
      return await this.withTransaction(fn);
    } finally {
      release();
    }
  }
}

export function assertWorkspace(workspace_id: string, data: WorkspaceData): void {
  const groups: unknown[][] = [
    data.products,
    data.shows,
    data.lots,
    data.snapshots,
    data.sessions,
    data.outcomes,
    data.sales,
    data.idempotency,
    data.operations,
    data.audit,
    data.feeProfiles,
    data.planChecks ?? [],
    data.feeRuleReviews ?? [],
    data.inventoryMovements ?? [],
    data.lossConfirmations ?? [],
  ];
  for (const group of groups) {
    for (const row of group) {
      const id = (row as { workspace_id?: string }).workspace_id;
      if (id !== workspace_id) {
        throw new DomainError(ErrorCode.WORKSPACE_MISMATCH, "Entity workspace_id does not match the repository workspace", {
          workspace_id,
          entity_workspace_id: id,
        });
      }
    }
  }
  for (const lot of data.lots) {
    if (!data.shows.some((show) => show.id === lot.show_id && show.workspace_id === workspace_id)) {
      throw new DomainError(ErrorCode.WORKSPACE_MISMATCH, "ShowLot references a show outside the workspace");
    }
  }
}
