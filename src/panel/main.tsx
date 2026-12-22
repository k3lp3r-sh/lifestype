import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "../shared/theme.css";
import "./panel.css";
import { Panel } from "./Panel";
import { applyTheme, getStoredTheme } from "../shared/themeMode";

// The desktop panel: a read-only insights board. Rust pins it into the
// desktop layer and sizes it (see src-tauri/src/desktop.rs).
applyTheme(getStoredTheme());

// Always on: Alt+F4 on the panel does nothing (quit from the tray).
void getCurrentWindow().onCloseRequested((e) => e.preventDefault());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
