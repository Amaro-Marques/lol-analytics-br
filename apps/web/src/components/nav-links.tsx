"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { focusRing } from "./ui";

export interface NavItem {
  readonly href: string;
  readonly label: string;
}

/** Links da barra superior, com a página atual marcada. Só o realce precisa do cliente. */
export function NavLinks({ items }: { readonly items: readonly NavItem[] }) {
  const pathname = usePathname();

  return (
    <ul className="flex items-center gap-1">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex h-14 items-center px-3 text-sm font-medium transition-colors ${focusRing} ${
                active
                  ? "text-parchment after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-gold"
                  : "text-mist hover:text-parchment"
              }`}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
