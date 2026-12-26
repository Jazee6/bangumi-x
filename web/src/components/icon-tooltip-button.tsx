import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** 仅图标的次要操作，名称通过 Tooltip 与 aria-label 提供。 */
export function IconTooltipButton({
  label,
  children,
  ...props
}: { label: string } & Omit<React.ComponentProps<typeof Button>, "size" | "aria-label">) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="outline" size="icon" aria-label={label} {...props} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
