export class CoalescedTask {
  private requested = false;
  private running: Promise<void> | undefined;

  constructor(private readonly task: () => Promise<void>) {}

  request = (): Promise<void> => {
    this.requested = true;
    this.running ??= this.drain();
    return this.running;
  };

  private readonly drain = async (): Promise<void> => {
    try {
      while (this.requested) {
        this.requested = false;
        await this.task();
      }
    } finally {
      this.running = undefined;
    }
  };
}
