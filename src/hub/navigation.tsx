"use client";

import { createContext, useContext } from "react";

export type HubNavigateFn = (href: string) => void;

const HubNavigationContext = createContext<HubNavigateFn | null>(null);

export const HubNavigationProvider = HubNavigationContext.Provider;

export function useHubNavigate(): HubNavigateFn | null {
  return useContext(HubNavigationContext);
}
