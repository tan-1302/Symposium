/**
 * Demo-only fault injection and controlled barriers for the simulated
 * generation lifecycle. Not imported by feature components and never present
 * outside the IndexedDB demo adapter.
 */
export type SimulatedGenerationFault =
  | "validation"
  | "publication"
  | "transient";

export interface GenerationSimulatorSnapshot {
  readonly holdBeforePublish: boolean;
  readonly nextFault: SimulatedGenerationFault | null;
  readonly corruptNextFixture: boolean;
}

export class GenerationSimulator {
  private held = false;
  private nextFault: SimulatedGenerationFault | null = null;
  private corruptFixture = false;

  holdBeforePublish(): void {
    this.held = true;
  }

  releaseHeldGeneration(): void {
    this.held = false;
  }

  failNext(fault: SimulatedGenerationFault): void {
    this.nextFault = fault;
  }

  corruptNextFixture(): void {
    this.corruptFixture = true;
  }

  clearFaults(): void {
    this.nextFault = null;
    this.corruptFixture = false;
  }

  reset(): void {
    this.held = false;
    this.nextFault = null;
    this.corruptFixture = false;
  }

  get isHeldBeforePublish(): boolean {
    return this.held;
  }

  consumeFault(fault: SimulatedGenerationFault): boolean {
    if (this.nextFault !== fault) return false;
    this.nextFault = null;
    return true;
  }

  consumeCorruptFixture(): boolean {
    if (!this.corruptFixture) return false;
    this.corruptFixture = false;
    return true;
  }

  snapshot(): GenerationSimulatorSnapshot {
    return {
      holdBeforePublish: this.held,
      nextFault: this.nextFault,
      corruptNextFixture: this.corruptFixture,
    };
  }
}
