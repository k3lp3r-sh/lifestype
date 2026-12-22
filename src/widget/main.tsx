import React from "react";
import ReactDOM from "react-dom/client";
import "../shared/theme.css";
import "./widget.css";
import { Widget } from "./Widget";
import { applyTheme, getStoredTheme } from "../shared/themeMode";

applyTheme(getStoredTheme());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Widget />
  </React.StrictMode>,
);
