"use client";

import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { useHubNavigate } from "./navigation";

interface ShimLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  href: string | { pathname?: string };
  prefetch?: boolean;
  replace?: boolean;
  scroll?: boolean;
}

export default function HubNextLinkShim({
  href,
  onClick,
  ...rest
}: ShimLinkProps) {
  const { prefetch, replace, scroll, ...anchorProps } = rest;
  void prefetch;
  void replace;
  void scroll;
  const navigate = useHubNavigate();
  const resolvedHref = typeof href === "string" ? href : (href.pathname ?? "/");

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (resolvedHref.startsWith("/") && navigate) {
      event.preventDefault();
      navigate(resolvedHref);
    }
  };

  return <a href={resolvedHref} onClick={handleClick} {...anchorProps} />;
}
