import { cloneElement } from "react";
import { useRouterState } from "@tanstack/react-router";

import { NAVIGATION_ITEMS } from "@/components/navigation";

export function BottomNavigation() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <nav
      data-slot="bottom-navigation"
      aria-label="主导航"
      className="app-blur fixed inset-x-0 bottom-0 z-20 grid h-14 grid-cols-5 border-t md:hidden"
    >
      {NAVIGATION_ITEMS.map(({ label, icon: Icon, link, isActive }) =>
        cloneElement(
          link as React.ReactElement<React.ComponentPropsWithoutRef<"a">>,
          {
            key: label,
            "aria-current": isActive(pathname) ? "page" : undefined,
            className:
              "text-muted-foreground aria-[current=page]:text-foreground focus-visible:ring-ring/50 flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-inset",
          },
          <Icon className="size-5" aria-hidden="true" />,
          label,
        ),
      )}
    </nav>
  );
}
