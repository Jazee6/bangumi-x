import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

export function CollapsibleSummary({ text }: { text: string }) {
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const summary = summaryRef.current;
    if (!summary) {
      return;
    }

    const updateOverflow = () => {
      if (!expanded) {
        setOverflowing(summary.scrollHeight > summary.clientHeight + 1);
      }
    };

    updateOverflow();
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(summary);
    return () => observer.disconnect();
  }, [expanded, text]);

  // 收起时去掉空行，避免截断处落在空行上，只剩一行省略号。
  return (
    <div className="relative">
      <p
        ref={summaryRef}
        className={expanded ? "whitespace-pre-line" : "line-clamp-5 pr-12 whitespace-pre-line"}
      >
        {expanded ? text : text.replace(/\s*\n\s*/g, "\n")}
      </p>
      {(overflowing || expanded) && (
        <Button
          type="button"
          variant={expanded ? "link" : "summary"}
          size={expanded ? "inline" : "summary"}
          aria-expanded={expanded}
          className={expanded ? "mt-1" : "absolute right-0 bottom-0"}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "收起" : "展开"}
        </Button>
      )}
    </div>
  );
}
