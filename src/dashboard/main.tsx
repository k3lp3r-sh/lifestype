import React from "react";
import ReactDOM from "react-dom/client";
import "../shared/theme.css";
import "./dashboard.css";
import { Dashboard } from "./Dashboard";
import { applyTheme, getStoredTheme } from "../shared/themeMode";

applyTheme(getStoredTheme());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Dashboard />
  </React.StrictMode>,
);
