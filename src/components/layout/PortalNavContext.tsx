import { createContext, useContext } from 'react';

export interface PortalNavigationContextValue {
  openNavigation: () => void;
}

export const PortalNavigationContext = createContext<PortalNavigationContextValue>({
  openNavigation: () => undefined,
});

export function usePortalNavigation(): PortalNavigationContextValue {
  return useContext(PortalNavigationContext);
}
