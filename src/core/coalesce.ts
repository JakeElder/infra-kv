/**
 * Serialize task runs while retaining requests that arrive during active work.
 */
export class CoalescedTask {
  private requested = false;
  private running: Promise<void> | undefined;

  constructor(private readonly task: () => Promise<void>) {}

  /**
   * Request a run and return the shared drain promise for all queued callers.
   */
  request = (): Promise<void> => {
    this.requested = true;
    this.running ??= this.drain();
    return this.running;
  };

  private readonly drain = async (): Promise<void> => {
    let failed = false;
    let failure: unknown;
    try {
      while (this.requested) {
        this.requested = false;
        try {
          await this.task();
        } catch (error) {
          if (!failed) failure = error;
          failed = true;
        }
      }
      if (failed) throw failure;
    } finally {
      this.running = undefined;
    }
  };
}
