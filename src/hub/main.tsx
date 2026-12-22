import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installHubApiFetch } from "@/lib/hub-bridge";
import "../app/globals.css";
import { HubApp } from "./HubApp";

declare const __HUB_API_BASE__: string | undefined;

installHubApiFetch(typeof __HUB_API_BASE__ === "string" ? __HUB_API_BASE__ : "");

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <HubApp />
    </StrictMode>,
  );
}
