import { DomainError, ErrorCode } from "./errors";
import type { Actor, Role } from "./types";

export type Permission =
  | "read"
  | "write_plan"
  | "verify"
  | "start_session"
  | "record_sale"
  | "correct_sale"
  | "cancel_session"
  | "manage_fees"
  | "sync_cost";

const MATRIX: Record<Role, Permission[]> = {
  Owner: ["read", "write_plan", "verify", "start_session", "record_sale", "correct_sale", "cancel_session", "manage_fees", "sync_cost"],
  Operator: ["read", "write_plan", "verify", "start_session", "record_sale", "correct_sale", "sync_cost"],
  Viewer: ["read"],
};

export function can(actor: Actor, permission: Permission): boolean {
  return MATRIX[actor.role].includes(permission);
}

export function assertCan(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) {
    throw new DomainError(ErrorCode.FORBIDDEN, `${actor.role} cannot perform ${permission}`);
  }
}

/** Test-only auth helper. Throws if constructed in a production environment. */
export function createTestAuthAdapter(actors: Actor[], env: { NODE_ENV?: string } = process.env): { actor(user_id: string): Actor } {
  if ((env.NODE_ENV ?? "") === "production") {
    throw new Error("Test auth adapter cannot run in production");
  }
  return {
    actor(user_id: string): Actor {
      const found = actors.find((row) => row.user_id === user_id);
      if (!found) throw new DomainError(ErrorCode.FORBIDDEN, "Unknown actor");
      return found;
    },
  };
}
