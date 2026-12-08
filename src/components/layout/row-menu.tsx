"use client";

import { MoreHorizontal } from "lucide-react";
import * as React from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** Declarative menu description rendered as both a right-click menu and a hover "…" dropdown. */
export type MenuAction =
  /** `keepOpen` leaves the menu up after the pick, for a list of ticks made one after another. */
  | { type: "item"; label: string; icon?: React.ReactNode; onSelect: () => void; destructive?: boolean; disabled?: boolean; hint?: string; testId?: string; accent?: boolean; keepOpen?: boolean }
  /**
   * A sub-menu of more actions, or — with `content` — a panel such as a colour
   * picker. `accent` marks the one entry the menu is really there for, so it
   * is found without being read: on the allocation queue that is allocating.
   */
  | { type: "sub"; label: string; icon?: React.ReactNode; items?: MenuAction[]; content?: React.ReactNode; contentClassName?: string; disabled?: boolean; accent?: boolean }
  | { type: "label"; label: string }
  | { type: "separator" };

/**
 * For menu actions that open a field and focus it — Rename, Add subitem.
 *
 * A Radix menu keeps a focus trap until it has finished closing, so a field
 * mounted straight from `onSelect` is focused into a DOM that is still tearing
 * down: the trap takes the focus back, the field's blur handler saves and closes
 * it, and the rename appears to flash and vanish. Wrapping the action in `run`
 * holds it until the menu is gone, and stops the menu handing focus back to its
 * own button on the way out.
 *
 * Pass `onCloseAutoFocus` to the menu content — both DropdownMenuContent and
 * ContextMenuContent take it.
 */
export function useMenuFocusGuard() {
  const pending = React.useRef<(() => void) | null>(null);
  return React.useMemo(
    () => ({
      run: (action: () => void) => {
        pending.current = action;
      },
      onCloseAutoFocus: (event: Event) => {
        const action = pending.current;
        if (!action) return;
        pending.current = null;
        event.preventDefault();
        action();
      },
    }),
    [],
  );
}

/**
 * The entries a menu exists for (allocating, sending back): a heavier label in
 * full-contrast text and the icon in the brand's colour. No tint behind them,
 * which would read as the row the pointer is on.
 */
const ACCENT_ITEM = "font-semibold text-foreground focus:text-foreground data-[state=open]:text-foreground [&_svg]:text-primary!";

/** Renders actions as right-click menu entries. */
export function renderContext(actions: MenuAction[]): React.ReactNode {
  return actions.map((action, index) => {
    switch (action.type) {
      case "separator":
        return <ContextMenuSeparator key={index} />;
      case "label":
        return <ContextMenuLabel key={index}>{action.label}</ContextMenuLabel>;
      case "sub":
        return (
          <ContextMenuSub key={index}>
            <ContextMenuSubTrigger disabled={action.disabled} className={cn(action.accent && ACCENT_ITEM)} data-testid={action.accent ? "menu-accent" : undefined}>
              {action.icon} <span className="min-w-0 truncate">{action.label}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className={action.contentClassName ?? "w-48"}>{action.content ?? renderContext(action.items ?? [])}</ContextMenuSubContent>
          </ContextMenuSub>
        );
      case "item":
        return (
          <ContextMenuItem
            key={index}
            onSelect={(event) => {
              if (action.keepOpen) event.preventDefault();
              action.onSelect();
            }}
            disabled={action.disabled}
            variant={action.destructive ? "destructive" : "default"}
            className={cn(action.accent && ACCENT_ITEM)}
            data-testid={action.testId}
          >
            {action.icon} <span className="min-w-0 truncate">{action.label}</span>
            {action.hint && <span className="ml-auto max-w-24 shrink-0 truncate text-2xs whitespace-nowrap text-muted-foreground">{action.hint}</span>}
          </ContextMenuItem>
        );
    }
  });
}

/** Renders the same actions inside a "…" dropdown. */
export function renderDropdown(actions: MenuAction[]): React.ReactNode {
  return actions.map((action, index) => {
    switch (action.type) {
      case "separator":
        return <DropdownMenuSeparator key={index} />;
      case "label":
        return <DropdownMenuLabel key={index}>{action.label}</DropdownMenuLabel>;
      case "sub":
        return (
          <DropdownMenuSub key={index}>
            <DropdownMenuSubTrigger disabled={action.disabled} className={cn(action.accent && ACCENT_ITEM)} data-testid={action.accent ? "menu-accent" : undefined}>
              {action.icon} <span className="min-w-0 truncate">{action.label}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className={action.contentClassName ?? "w-48"}>{action.content ?? renderDropdown(action.items ?? [])}</DropdownMenuSubContent>
          </DropdownMenuSub>
        );
      case "item":
        return (
          <DropdownMenuItem
            key={index}
            onSelect={(event) => {
              if (action.keepOpen) event.preventDefault();
              action.onSelect();
            }}
            disabled={action.disabled}
            variant={action.destructive ? "destructive" : "default"}
            className={cn(action.accent && ACCENT_ITEM)}
            data-testid={action.testId}
          >
            {action.icon} <span className="min-w-0 truncate">{action.label}</span>
            {action.hint && <span className="ml-auto max-w-24 shrink-0 truncate text-2xs whitespace-nowrap text-muted-foreground">{action.hint}</span>}
          </DropdownMenuItem>
        );
    }
  });
}

/**
 * Right-click on `children` opens `actions`: the same entries as the "…" menu
 * beside it, so anything with settings answers a right-click too. The child
 * must be one element that takes a ref (it becomes the trigger). Off while
 * `disabled` (a field open in it keeps the browser's own menu for paste).
 */
export function ContextActions({
  actions,
  children,
  disabled,
  className = "w-52",
  onCloseAutoFocus,
  fieldsKeepMenu,
  isolate,
}: {
  actions: MenuAction[];
  children: React.ReactElement;
  disabled?: boolean;
  className?: string;
  onCloseAutoFocus?: (event: Event) => void;
  /** A text field being typed in keeps the browser's own menu, for paste; the rest of the area opens this one. */
  fieldsKeepMenu?: boolean;
  /** Opens alone: a menu inside another one's area doesn't open both. */
  isolate?: boolean;
}) {
  // Whether the field pressed was already being typed in: the press itself focuses it.
  const typing = React.useRef(false);
  if (disabled || actions.length === 0) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        onPointerDownCapture={fieldsKeepMenu ? (event) => void (typing.current = isFocusedField(event.target)) : undefined}
        onContextMenuCapture={fieldsKeepMenu ? (event) => typing.current && event.stopPropagation() : undefined}
        onContextMenu={isolate ? (event) => event.stopPropagation() : undefined}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className={className} onCloseAutoFocus={onCloseAutoFocus} data-testid="context-menu">
        {renderContext(actions)}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Whether `target` is in a text field that has the focus: right-clicked, it keeps the browser's own menu (paste). */
function isFocusedField(target: EventTarget | null): boolean {
  const field = (target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
  const focused = document.activeElement;
  return !!field && !!focused && (field === focused || field.contains(focused));
}

export interface RowMenuProps {
  /** Accessible name for the hover button, e.g. "Options for Brand". */
  label: string;
  actions: MenuAction[];
  children: React.ReactNode;
  className?: string;
  /** Hide the hover button (context menu still works). */
  hideButton?: boolean;
}

/**
 * Wraps a sidebar row so it gets a right-click context menu and a hover-revealed
 * "…" button that opens the same actions.
 */
export function RowMenu({ label, actions, children, className, hideButton }: RowMenuProps) {
  const [open, setOpen] = React.useState(false);
  if (actions.length === 0) return <>{children}</>;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className={cn("group/menu relative flex min-w-0 items-center", className)}>
          <div className="min-w-0 flex-1">{children}</div>
          {!hideButton && (
            <DropdownMenu open={open} onOpenChange={setOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={label}
                  className={cn(
                    "absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 group-hover/menu:opacity-100",
                    open && "opacity-100",
                  )}
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="right" className="w-52">
                {renderDropdown(actions)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">{renderContext(actions)}</ContextMenuContent>
    </ContextMenu>
  );
}
