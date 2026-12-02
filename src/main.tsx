import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/theme.css";
import type { WindowLabel } from "./ipc";

const MainWindow = lazy(() =>
  import("./windows/main/MainWindow").then((m) => ({ default: m.MainWindow }))
);
const HudWindow = lazy(() =>
  import("./windows/hud/HudWindow").then((m) => ({ default: m.HudWindow }))
);
const CursorHaloWindow = lazy(() =>
  import("./windows/halo/CursorHaloWindow").then((m) => ({
    default: m.CursorHaloWindow,
  }))
);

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

  return (
    <Suspense fallback={null}>
      {windowLabel === "hud" ? (
        <HudWindow />
      ) : windowLabel === "cursor-halo" ? (
        <CursorHaloWindow />
      ) : (
        <MainWindow />
      )}
    </Suspense>
  );
}

const rootEl = document.getElementById("root")!;
rootEl.dataset.window = resolveWindowLabel();

createRoot(rootEl).render(
  <StrictMode>
    <AppRouter />
  </StrictMode>
);
