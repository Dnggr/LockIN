/** Lets the sync layer tell the auth layer about listener errors without importing it. */
let handler: ((err: unknown) => void) | null = null

export function setAuthErrorHandler(fn: ((err: unknown) => void) | null): void {
  handler = fn
}

export function reportListenError(err: unknown): void {
  handler?.(err)
}
