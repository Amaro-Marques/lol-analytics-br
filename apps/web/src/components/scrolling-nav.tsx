"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Folga entre a aba selecionada e a borda, para aparecer que há mais abas ao lado. */
const EDGE_PX = 16;

/**
 * Faixa de abas que, ao abrir e ao trocar de aba, rola até a selecionada. Mexe só na rolagem
 * horizontal da própria faixa: `scrollIntoView` também moveria a página na vertical.
 */
export function ScrollingNav({
  label,
  selected,
  className,
  children,
}: {
  readonly label: string;
  /** Aba aberta: quando muda, a faixa confere de novo se ela está visível. */
  readonly selected: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const nav = ref.current;
    const current = nav?.querySelector('[aria-current="page"]');
    if (!nav || !current) return;
    const outer = nav.getBoundingClientRect();
    const inner = current.getBoundingClientRect();
    if (inner.right > outer.right - EDGE_PX) {
      nav.scrollLeft += inner.right - outer.right + EDGE_PX;
    } else if (inner.left < outer.left + EDGE_PX) {
      nav.scrollLeft -= outer.left + EDGE_PX - inner.left;
    }
  }, [selected]);

  return (
    <nav ref={ref} aria-label={label} className={className}>
      {children}
    </nav>
  );
}
