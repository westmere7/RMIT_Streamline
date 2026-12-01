"use client";

import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Where a sheet's edits stand: waiting to save, saving, saved or failed (nothing while idle). */
export function SaveIndicator({ state }: { state: "idle" | "pending" | "saving" | "error" }) {
  if (state === "idle") return null;
  return (
    <span className={cn("flex items-center gap-1 text-2xs", state === "error" ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
      {state === "saving" || state === "pending" ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
      {state === "pending" ? "Unsaved changes" : state === "saving" ? "Saving…" : "Could not save"}
    </span>
  );
}
