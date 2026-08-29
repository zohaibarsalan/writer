export type ThemeMode = "system" | "dark" | "light";

const THEME_KEY = "writer.theme";
const THEME_EVENT = "writer-theme-change";

export function getThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  const stored = localStorage.getItem(THEME_KEY);
  return stored === "dark" || stored === "light" || stored === "system" ? stored : "system";
}

function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode !== "system") return mode;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyResolvedTheme(mode: ThemeMode) {
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function setThemeMode(mode: ThemeMode) {
  localStorage.setItem(THEME_KEY, mode);
  applyResolvedTheme(mode);
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function cycleThemeMode(): ThemeMode {
  const current = getThemeMode();
  const next: ThemeMode = current === "system" ? "dark" : current === "dark" ? "light" : "system";
  setThemeMode(next);
  return next;
}

export function subscribeTheme(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: light)");
  const onModeChange = () => callback();
  const onSystemChange = () => {
    if (getThemeMode() !== "system") return;
    applyResolvedTheme("system");
    callback();
  };

  window.addEventListener(THEME_EVENT, onModeChange);
  media.addEventListener("change", onSystemChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onModeChange);
    media.removeEventListener("change", onSystemChange);
  };
}
