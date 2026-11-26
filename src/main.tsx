import { createRoot } from "react-dom/client";

const route = window.location.hash.slice(1);
const windowLabel = route === "hud" || route === "cursor-halo" ? route : "main";
const root = document.getElementById("root")!;
root.dataset.window = windowLabel;
createRoot(root).render(null);
