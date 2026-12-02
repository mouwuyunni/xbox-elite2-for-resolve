declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const search = new URLSearchParams(window.location.search);
  if (search.get("mock") === "1") return false;
  return typeof window.__TAURI_INTERNALS__ !== "undefined";
}

export function isMockMode(): boolean {
  return !isTauriRuntime();
}
