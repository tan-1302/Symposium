/**
 * AI-01 provider registry.
 *
 * Resolves provider instances. Production resolves Groq with a decrypted
 * credential key; tests can inject deterministic doubles.
 */

import { GroqProvider } from "@/server/ai/groq-provider";
import type { AIProvider } from "@/server/ai/provider";

export class AIProviderRegistry {
  constructor(
    private readonly resolveGroq: (apiKey: string) => GroqProvider,
    private readonly apiKey: string | null,
  ) {}

  resolve(): AIProvider {
    if (!this.apiKey) {
      throw new Error("Groq credential is not available.");
    }
    return this.resolveGroq(this.apiKey);
  }
}
