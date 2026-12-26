// Test-only stand-in for the Muse Space SDK, which is not publicly available.
// It models just the surface this repository uses. It is never shipped.
import { z } from "zod";

export { z };

type Contract = { request: z.ZodType; response: z.ZodType };
export type PrivilegedResponse<C extends Contract> = z.infer<C["response"]>;

export function definePrivilegedContracts<T extends Record<string, Contract>>(contracts: T): T {
  return contracts;
}

export function definePrivilegedHandlers<T extends Record<string, Contract>>(
  _contracts: T,
  handlers: { [K in keyof T]: (args: z.infer<T[K]["request"]>) => Promise<z.infer<T[K]["response"]>> },
) {
  return handlers;
}

export interface ActionContext {
  executePrivileged<C extends Contract>(contract: C, args: z.infer<C["request"]>): Promise<z.infer<C["response"]>>;
}

export interface Action<Req extends z.ZodType, Res extends z.ZodType> {
  description: string;
  request: Req;
  response: Res;
  privileged?: Contract[];
  handler(ctx: ActionContext, args: z.infer<Req>): Promise<z.infer<Res>>;
}

export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(action: Action<Req, Res>): Action<Req, Res> {
  return action;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ActionsModule = Record<string, Action<any, any>>;
