/**
 * Best-effort prompt notification for persisted account status changes.
 * Authorization never depends on delivery of this message: every protected
 * repository transaction verifies persisted active-account status and roles.
 */
export const ACCOUNT_STATUS_CHANNEL = "symposium.account.status.v1";

export interface AccountStatusMessage {
  readonly kind: "account-status";
  readonly userId: string;
  readonly status: "active" | "disabled";
  readonly at: string;
}

export function broadcastAccountStatusChange(
  userId: string,
  status: "active" | "disabled",
): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const channel = new BroadcastChannel(ACCOUNT_STATUS_CHANNEL);
    const message: AccountStatusMessage = {
      kind: "account-status",
      userId,
      status,
      at: new Date().toISOString(),
    };
    channel.postMessage(message);
    channel.close();
  } catch {
    // Best effort; authorization gates remain authoritative without delivery.
  }
}
