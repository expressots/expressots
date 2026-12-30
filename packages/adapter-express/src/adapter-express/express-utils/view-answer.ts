import type { Application, Response } from "express";
import { thrownError } from "./thrown-error.js";

/** What `res.render()` has begun, on the response of the request. */
interface ViewAnswer {
  /** Resolves when the view is sent, or with why it is not. */
  done: Promise<{ error: unknown } | undefined>;
  /** Whether the route waits for it, and passes its error on. */
  awaited: boolean;
  /** Whether the route has failed since: its error is the answer. */
  dropped: boolean;
}

const VIEW = Symbol("expressots.view-answer");
const TRACKED = Symbol("expressots.views-tracked");

type ViewResponse = Response & { [VIEW]?: ViewAnswer };

/**
 * Let the routes of an application know that a handler called `res.render()`,
 * which returns before the view is ready and gives no promise. A call with a
 * callback of the caller's own is left to Express.
 *
 * Done once, on the prototype of the application's responses.
 *
 * @param app - The application.
 * @param warn - Logs a view that comes after the request was answered.
 */
export function trackViews(app: Application, warn: (message: string) => void): void {
  const { response } = app as Application & { response?: Response & { [TRACKED]?: boolean } };
  if (!response?.render || Object.prototype.hasOwnProperty.call(response, TRACKED)) return;
  response[TRACKED] = true;
  const render = response.render as (...args: Array<unknown>) => void;

  response.render = function (
    this: ViewResponse,
    name: string,
    options?: unknown,
    callback?: unknown,
  ): void {
    if (callback || typeof options === "function") {
      render.call(this, name, options, callback);
      return;
    }

    let settle!: (failure?: { error: unknown }) => void;
    const view: ViewAnswer = {
      done: new Promise((resolve) => (settle = resolve)),
      awaited: false,
      dropped: false,
    };
    const fail = (thrown: unknown): void => {
      // Express reports a missing file before `render()` returns. The route
      // gets the time to wait for the view, and then passes the error on.
      setImmediate(() => {
        const error = thrownError(thrown);
        if (view.awaited || view.dropped) {
          settle({ error });
          return;
        }
        settle();
        this.req.next?.(error);
      });
    };

    render.call(this, name, options, (error: unknown, html: string) => {
      if (error) {
        fail(error);
        return;
      }
      if (this.headersSent) {
        if (!view.dropped)
          warn(`The view "${name}" is not sent: the request was answered before it was ready.`);
      } else if (!view.dropped) {
        try {
          this.send(html);
        } catch (failure) {
          fail(failure);
          return;
        }
      }
      settle();
    });
    // Not for a call that threw: its error is the caller's.
    this[VIEW] = view;
  } as Response["render"];
}

/**
 * Wait for the view that `res.render()` has begun.
 *
 * @returns `undefined` when there is none. The promise rejects with the error
 *   of the view.
 */
export function viewAnswer(res: Response): Promise<void> | undefined {
  const view = (res as ViewResponse)[VIEW];
  if (!view) return undefined;
  view.awaited = true;
  return view.done.then((failure) => {
    if (failure) throw failure.error;
  });
}

/** The route has failed: a view that is not sent yet must not answer. */
export function dropView(res: Response): void {
  const view = (res as ViewResponse)[VIEW];
  if (view) view.dropped = true;
}
