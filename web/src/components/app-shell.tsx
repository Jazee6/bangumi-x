import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ProgressProvider, useProgress } from "@bprogress/react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Tv } from "lucide-react";

import type { SourceMetadata } from "share";

import { AppSidebar } from "@/components/app-sidebar";
import { BottomNavigation } from "@/components/bottom-navigation";
import { HeaderActions } from "@/components/header-actions";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "cn";

interface HeaderTitleContextValue {
  setHeaderTitle: (title: string | null) => void;
}

const HeaderTitleContext = createContext<HeaderTitleContextValue | null>(null);

export function AppShell({ children }: { children: React.ReactNode }) {
  const [headerTitle, setHeaderTitle] = useState<string | null>(null);
  const scrolled = useScrolled();
  const source = useRouterState({
    select: (state) => {
      for (const match of [...state.matches].reverse()) {
        const data = match.loaderData;
        if (data && typeof data === "object" && "source" in data) {
          return (data as { source?: SourceMetadata }).source;
        }
      }
      return undefined;
    },
  });

  return (
    <ProgressProvider color="var(--primary)" height="4px" options={{ showSpinner: false }}>
      <RouteProgress />
      <HeaderTitleContext.Provider value={{ setHeaderTitle }}>
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
            <SidebarInset className="isolate pb-14 md:pb-0">
              <header
                data-scrolled={scrolled}
                className="data-[scrolled=true]:app-blur sticky top-0 z-10 flex h-12 shrink-0 items-center gap-3 px-4"
              >
                <SidebarTrigger className="hidden md:inline-flex" />
                <Button
                  nativeButton={false}
                  size="icon-sm"
                  className="md:hidden"
                  render={<Link to="/" aria-label="Bangumi X" />}
                >
                  <Tv />
                </Button>
                <div className="min-w-0 flex-1">
                  <span
                    data-slot="header-title"
                    className={cn(
                      "block truncate text-sm font-medium transition-all duration-150 ease-out",
                      headerTitle
                        ? "translate-y-0 opacity-100"
                        : "pointer-events-none translate-y-1 opacity-0",
                    )}
                  >
                    {headerTitle ?? ""}
                  </span>
                </div>
                <HeaderActions source={source} />
              </header>
              {children}
              <BottomNavigation />
            </SidebarInset>
          </SidebarProvider>
        </TooltipProvider>
      </HeaderTitleContext.Provider>
    </ProgressProvider>
  );
}

/** 页面停在顶部时顶栏保持透明，让详情页的氛围背景延伸到顶栏之后。 */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 0);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return scrolled;
}

function RouteProgress() {
  const isLoading = useRouterState({ select: (state) => state.isLoading });
  const { start, stop } = useProgress();

  useEffect(() => {
    if (isLoading) start();
    else stop();
  }, [isLoading, start, stop]);

  return null;
}

/**
 * 页面主标题。滚动离开视口后在顶部 Header 中显示。
 */
export function HeaderTitle({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const context = useContext(HeaderTitleContext);
  const ref = useRef<HTMLHeadingElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const heading = ref.current;
    if (!heading) return;

    const observer = new IntersectionObserver(([entry]) => setHidden(!entry?.isIntersecting), {
      rootMargin: "-48px 0px 0px 0px",
    });
    observer.observe(heading);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    context?.setHeaderTitle(hidden ? textContentOf(children) : null);
    return () => context?.setHeaderTitle(null);
  }, [context, hidden, children]);

  return (
    <h1 ref={ref} className={className}>
      {children}
    </h1>
  );
}

function textContentOf(node: React.ReactNode): string | null {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    const text = node.map(textContentOf).filter(Boolean).join("");
    return text || null;
  }
  return null;
}
