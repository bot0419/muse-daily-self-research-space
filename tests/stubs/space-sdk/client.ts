// Test-only stand-in for "@hatch/space-sdk/client". Calls are routed to the
// functions a test registers with setTestActions().
import type { z } from "zod";
import type { Action } from "./index";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyActions = Record<string, Action<any, any>>;
export type ActionClient<A extends AnyActions> = {
  [K in keyof A]: (args: z.infer<A[K]["request"]>) => Promise<z.infer<A[K]["response"]>>;
};
export type ApiRequest<C, K extends keyof C> = C[K] extends (args: infer R) => unknown ? R : never;
export type ApiResponse<C, K extends keyof C> = C[K] extends (args: never) => Promise<infer R> ? R : never;

type Impl = Record<string, (args: unknown) => Promise<unknown>>;
let impl: Impl = {};
export function setTestActions(next: Impl): void {
  impl = next;
}

export function createActionClient<A extends AnyActions>(): ActionClient<A> {
  return new Proxy({}, {
    get: (_target, name) => async (args: unknown) => {
      const fn = impl[String(name)];
      if (!fn) throw new Error(`no test action registered: ${String(name)}`);
      return fn(args);
    },
  }) as ActionClient<A>;
}

export function SafeAreaTopScrim(_props: { backgroundColor?: string }): null {
  return null;
}
