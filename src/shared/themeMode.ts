// Light/dark selection, shared across the widget and dashboard windows
// (same origin => shared localStorage). Dark is the default.
export type Theme = "dark" | "light";

const KEY = "lifestype-theme";

export function getStoredTheme(): Theme {
  return localStorage.getItem(KEY) === "light" ? "light" : "dark";
}

export function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
}

export function setTheme(t: Theme): void {
  localStorage.setItem(KEY, t);
  applyTheme(t);
}
