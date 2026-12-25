/** How long the check waits for the hooks that end the start. */
const START_LIMIT = 10_000;

/**
 * The check for the interceptors (EXP4017) during one start. It has to come
 * after `postServerInitialization()` and the providers' `bootstrap()`, which
 * may still bind, so the application says when they begin and how they end.
 *
 * Each start has its own: hooks of a start that was stopped may end much
 * later, when the application has started again.
 */
export class StartCheck {
  /** What to call, once the routes are registered. Undefined without need. */
  report: ((isStarting: boolean) => void) | undefined;
  private isOver = false;
  private limit: NodeJS.Timeout | undefined;

  /**
   * The hooks begin. One that never ends must not hide what is wrong: the
   * report comes after `START_LIMIT` all the same, or when the process has
   * nothing left to do and ends. `process.exit()` does not count: the hook it
   * interrupts might have bound what is missing.
   */
  begin(): void {
    if (this.isOver || !this.report) return;
    this.limit = setTimeout(this.reportEarly, START_LIMIT).unref();
    process.once("beforeExit", this.reportEarly);
  }

  /** The hooks have ended. */
  end(): void {
    this.finish(false);
  }

  /** The start failed, or was stopped: what is missing no longer matters. */
  cancel(): void {
    this.isOver = true;
    clearTimeout(this.limit);
    process.off("beforeExit", this.reportEarly);
  }

  private readonly reportEarly = (): void => this.finish(true);

  private finish(isStarting: boolean): void {
    if (this.isOver) return;
    this.cancel();
    this.report?.(isStarting);
  }
}
