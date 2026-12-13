import type { AppSession, DemoSession } from "@/domain/identity";

/**
 * Browser-safe session boundary. The mock implementation switches between two
 * fixed demo identities; BE-02 replaces it with Supabase Auth outcomes.
 */
export interface IdentityPort {
  getSession(): Promise<AppSession>;
  listDemoSessions(): Promise<DemoSession[]>;
  switchDemoSession(sessionId: string): Promise<DemoSession>;
}
