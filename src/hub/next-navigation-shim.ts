import { useHubNavigate } from "./navigation";

export function useRouter() {
  const navigate = useHubNavigate();
  return {
    push: (href: string) => navigate?.(href),
    replace: (href: string) => navigate?.(href),
    refresh: () => {},
    back: () => {
      if (typeof window !== "undefined") window.history.back();
    },
    forward: () => {
      if (typeof window !== "undefined") window.history.forward();
    },
    prefetch: () => {},
  };
}

export function usePathname(): string {
  return "/";
}

export function useSearchParams(): URLSearchParams {
  if (typeof window === "undefined") return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

export function redirect(url: string): never {
  throw new Error(`redirect("${url}") is not supported in static hub build`);
}
