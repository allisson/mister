import "@mister/ui/styles.css";
import { initI18n } from "@mister/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { connect } from "./game/connection";
import { startPwa } from "./pwa";

startPwa();
await initI18n();

const worker = new Worker(new URL("./game/worker.ts", import.meta.url), { type: "module" });
const game = connect(worker);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App game={game} />
    </BrowserRouter>
  </StrictMode>,
);
