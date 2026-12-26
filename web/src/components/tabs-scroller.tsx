import { useEffect, useRef } from "react";

import { cn } from "cn";

const ACTIVE_TAB_SELECTOR = "[aria-current=page], [aria-current=date], [role=tab][data-active]";

/** 横向滚动的 tabs 容器；当前项变化时把它滚动到可见区域中间。 */
export function TabsScroller({
  activeKey,
  className,
  children,
}: {
  activeKey: string | number;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    const active = container?.querySelector<HTMLElement>(ACTIVE_TAB_SELECTOR);
    if (!container || !active) return;
    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    container.scrollLeft +=
      activeRect.left + activeRect.width / 2 - (containerRect.left + containerRect.width / 2);
  }, [activeKey]);

  return (
    <div ref={ref} className={cn("no-scrollbar min-w-0 overflow-x-auto", className)}>
      {children}
    </div>
  );
}
