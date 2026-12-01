import { AsyncLocalStorage } from "node:async_hooks";

// SQLite calls run synchronously inside the request's async context.
export const branchContext = new AsyncLocalStorage<string>();
export const activeBranch = () => branchContext.getStore() ?? "principal";
