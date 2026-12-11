(() => {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const control = document.querySelector("[data-theme-control]");
  const key = "m2-color-theme";
  let mode = "";
  try { mode = localStorage.getItem(key) || ""; } catch {}
  function apply() {
    const dark = mode ? mode === "dark" : media.matches;
    root.dataset.theme = dark ? "dark" : "light";
    if (control) {
      control.textContent = dark ? "浅色" : "深色";
      control.setAttribute("aria-label", dark ? "切换到浅色主题" : "切换到深色主题");
    }
  }
  control?.addEventListener("click", () => {
    mode = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem(key, mode); } catch {}
    apply();
  });
  media.addEventListener("change", apply);
  apply();
})();
