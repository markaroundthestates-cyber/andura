// Native no-op twin of src/util/sentry-sdk/index.js (@sentry/browser is web-only).
// Replaced by @sentry/react-native when native crash reporting is configured.
export function init() {}
export function captureException() {}
export function captureMessage() {}
export function withScope(cb) {
  if (typeof cb === 'function') {
    cb({
      setTag() {},
      setExtra() {},
      setContext() {},
      setLevel() {},
      setUser() {},
    });
  }
}
export async function close() {
  return true;
}
