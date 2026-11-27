import { DomainError, ErrorCode } from "../domain/errors";
import { assertWorkspace } from "./memory";
import { emptyData, type StorageAdapter, type WorkspaceData } from "./adapter";

export const LOCAL_STORAGE_KEY = "livecart-copilot-domain-v1.1.1";

export class LocalStorageAdapter implements StorageAdapter {
  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem">) {}

  async withTransaction<T>(fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T> {
    const backup = this.storage.getItem(LOCAL_STORAGE_KEY);
    try {
      return await fn(this);
    } catch (error) {
      if (backup === null) this.storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({}));
      else this.storage.setItem(LOCAL_STORAGE_KEY, backup);
      throw error;
    }
  }

  async load(workspace_id: string): Promise<WorkspaceData> {
    const all = this.readAll();
    return all[workspace_id] ? structuredClone(all[workspace_id]) : emptyData();
  }

  async save(workspace_id: string, data: WorkspaceData): Promise<void> {
    assertWorkspace(workspace_id, data);
    const all = this.readAll();
    all[workspace_id] = structuredClone(data);
    this.storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(all));
  }

  private readAll(): Record<string, WorkspaceData> {
    try {
      const raw = this.storage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, WorkspaceData>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      throw new DomainError(ErrorCode.SAVE_OUTCOME_UNKNOWN, "localStorage workspace could not be read");
    }
  }
}
