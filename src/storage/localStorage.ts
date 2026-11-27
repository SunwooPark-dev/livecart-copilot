import { DomainError, ErrorCode } from "../domain/errors";
import { assertWorkspace } from "./memory";
import { emptyData, normalizeWorkspace, type StorageAdapter, type WorkspaceData } from "./adapter";

export const LOCAL_STORAGE_KEY = "livecart-copilot-domain-v1.1.1";
const IDB_NAME = "livecart-copilot";
const IDB_STORE = "kv";

/**
 * Browser storage for the demo workspace.
 *
 * ReCAPTCHA Enterprise (App Check) has been observed calling `localStorage.clear()`
 * after first paint. This adapter keeps an in-memory snapshot and an IndexedDB
 * backup so a same-tab wipe cannot drop unsaved show data, and a later reload
 * can still restore the last snapshot.
 */
export class LocalStorageAdapter implements StorageAdapter {
  private readonly tails = new Map<string, Promise<void>>();
  private memory: Record<string, WorkspaceData> = {};
  private hydrated = false;

  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem">) {}

  async withTransaction<T>(fn: (tx: StorageAdapter) => Promise<T> | T): Promise<T> {
    await this.hydrate();
    const backup = structuredClone(this.readAll());
    try {
      return await fn(this);
    } catch (error) {
      this.persist(backup);
      throw error;
    }
  }

  async load(workspace_id: string): Promise<WorkspaceData> {
    await this.hydrate();
    const all = this.readAll();
    return all[workspace_id] ? normalizeWorkspace(structuredClone(all[workspace_id])) : emptyData();
  }

  async save(workspace_id: string, data: WorkspaceData): Promise<void> {
    assertWorkspace(workspace_id, data);
    await this.hydrate();
    const all = this.readAll();
    all[workspace_id] = structuredClone(data);
    this.persist(all);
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

  private persist(all: Record<string, WorkspaceData>): void {
    this.memory = structuredClone(all);
    const raw = JSON.stringify(all);
    try {
      this.storage.setItem(LOCAL_STORAGE_KEY, raw);
    } catch {
      // quota or a host-page restriction — memory + IndexedDB still hold the snapshot
    }
    void idbPut(raw);
  }

  private readAll(): Record<string, WorkspaceData> {
    try {
      const raw = this.storage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, WorkspaceData>;
        if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
          this.memory = structuredClone(parsed);
          return structuredClone(parsed);
        }
      }
    } catch {
      throw new DomainError(ErrorCode.SAVE_OUTCOME_UNKNOWN, "localStorage workspace could not be read");
    }
    return structuredClone(this.memory);
  }

  private async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;
    if (Object.keys(this.readAll()).length > 0) return;
    const raw = await idbGet();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, WorkspaceData>;
      if (parsed && typeof parsed === "object") {
        this.memory = parsed;
        try {
          this.storage.setItem(LOCAL_STORAGE_KEY, raw);
        } catch {
          /* recaptcha may clear it again */
        }
      }
    } catch {
      throw new DomainError(ErrorCode.SAVE_OUTCOME_UNKNOWN, "IndexedDB workspace could not be read");
    }
  }
}

function idbPut(value: string): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onerror = () => resolve();
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(value, LOCAL_STORAGE_KEY);
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => {
            req.result.close();
            resolve();
          };
        } catch {
          resolve();
        }
      };
    } catch {
      resolve();
    }
  });
}

function idbGet(): Promise<string | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction(IDB_STORE, "readonly");
          const get = tx.objectStore(IDB_STORE).get(LOCAL_STORAGE_KEY);
          get.onsuccess = () => {
            req.result.close();
            resolve(typeof get.result === "string" ? get.result : null);
          };
          get.onerror = () => {
            req.result.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}
