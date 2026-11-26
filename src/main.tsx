import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/theme.css";
import type { WindowLabel } from "./ipc";
import { MainWindow } from "./windows/main";
import { HudWindow } from "./windows/hud";
import { CursorHaloWindow } from "./windows/halo";

function resolveWindowLabel(): WindowLabel {
  const route = window.location.hash.slice(1);
  if (route === "hud" || route === "cursor-halo") {
    return route;
  }
  return "main";
}

function AppRouter() {
  const [windowLabel, setWindowLabel] = useState<WindowLabel>(resolveWindowLabel);

  useEffect(() => {
    const syncRoute = () => {
      const next = resolveWindowLabel();
      setWindowLabel(next);
      const rootEl = document.getElementById("root");
      if (rootEl) rootEl.dataset.window = next;
    };

    syncRoute();
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  if (windowLabel === "hud") {
    return <HudWindow />;
  }
  if (windowLabel === "cursor-halo") {
    return <CursorHaloWindow />;
  }
  return <MainWindow />;
}

const rootEl = document.getElementById("root")!;
rootEl.dataset.window = resolveWindowLabel();

createRoot(rootEl).render(
  <StrictMode>
    <AppRouter />
  </StrictMode>
);
