import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "outline" | "accent" | "warm";
}

export function Badge({
  className,
  variant = "default",
  children,
  ...props
}: BadgeProps) {
  const base =
    "inline-flex items-center rounded px-2 py-0.5 text-[11px] font-mono font-medium tracking-tight transition-colors";

  const variants = {
    default: "bg-secondary text-foreground border border-border",
    secondary: "bg-secondary text-secondary-foreground border border-border",
    outline: "border border-border text-muted-foreground",
    accent: "bg-accent/10 text-accent border border-accent/25",
    warm: "bg-secondary text-foreground border border-border",
  };

  return (
    <span className={cn(base, variants[variant], className)} {...props}>
      {children}
    </span>
  );
}
