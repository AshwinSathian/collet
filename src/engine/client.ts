import type { Data, Opts, Result } from "../core/types";
import { scriptURL } from "../app/tt";
import workerUrl from "./worker.ts?worker&url";
import type { FromWorker, ToWorker } from "./worker";

interface Job {
  token: number;
  op: string;
  input: Data;
  opts: Opts;
  timeout: number;
  strict: boolean;
  onProgress?: (f: number) => void;
  resolve(r: Result | null): void;
}

/**
 * Runs ops in one module worker. At most one job runs and one waits; a newer job replaces the
 * waiting one, whose promise resolves to null. Cancel and timeouts terminate the worker, because a
 * busy worker cannot hear a message.
 */
/** Time limit for an op's first run in a worker, which may include downloading its engine on a slow connection. */
const FIRST_RUN_TIMEOUT = 30_000;

export class Runner {
  private worker: Worker | null = null;
  private token = 0;
  private running: Job | null = null;
  private waiting: Job | null = null;
  private timer = 0;

  /** `strict` keeps the time limit on an op's first run too, instead of allowing for its engine download. */
  run(op: string, input: Data, opts: Opts, o: { timeout?: number; strict?: boolean; onProgress?: (f: number) => void } = {}): Promise<Result | null> {
    return new Promise((resolve) => {
      const job: Job = { token: ++this.token, op, input, opts, timeout: o.timeout ?? 0, strict: !!o.strict, onProgress: o.onProgress, resolve };
      if (this.waiting) this.waiting.resolve(null);
      this.waiting = job;
      if (!this.running) this.next();
    });
  }

  get busy() {
    return this.running !== null;
  }

  /** Stops the running job and drops the waiting one. Both resolve to null. */
  cancel() {
    this.waiting?.resolve(null);
    this.waiting = null;
    if (this.running) {
      this.running.resolve(null);
      this.running = null;
      this.reset();
    }
  }

  private reset() {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
  }

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(scriptURL(workerUrl), { type: "module", name: "collet-ops" });
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const job = this.running;
      if (!job || e.data.token !== job.token) return;
      if (e.data.t === "progress") return job.onProgress?.(e.data.f);
      if (e.data.t === "first") return job.strict ? undefined : this.arm(job, Math.max(job.timeout, FIRST_RUN_TIMEOUT)); // the engine may still be downloading
      clearTimeout(this.timer);
      this.running = null;
      job.resolve(e.data.result);
      this.next();
    };
    w.onerror = (e) => {
      e.preventDefault();
      const job = this.running;
      this.running = null;
      this.reset();
      job?.resolve({ ok: false, error: { message: "The tool's code failed to load. Check your connection and try again.", hint: "retry" } });
      this.next();
    };
    this.worker = w;
    return w;
  }

  private next() {
    const job = this.waiting;
    if (!job) return;
    this.waiting = null;
    this.running = job;
    const msg: ToWorker = { t: "run", token: job.token, op: job.op, input: job.input, opts: job.opts };
    this.ensure().postMessage(msg);
    this.arm(job, job.timeout);
  }

  private arm(job: Job, ms: number) {
    clearTimeout(this.timer);
    if (!job.timeout) return;
    this.timer = window.setTimeout(() => {
      if (this.running !== job) return;
      this.running = null;
      this.reset();
      job.resolve({ ok: false, error: { message: `Stopped after ${ms / 1000} seconds.`, hint: "timeout" } });
      this.next();
    }, ms);
  }
}
