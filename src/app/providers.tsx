"use client";

import { NativeContextMenuGuard } from "@/components/shared/native-context-menu-guard";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { useState } from "react";
import { Toaster } from "sonner";
import { ConnectionGuard } from "@/components/shared/connection-guard";
import { KeyboardInset } from "@/components/shared/keyboard-inset";
import { AuthProviderContext } from "@/features/auth/auth-context";
import { DataProviderContext } from "@/features/data/data-context";
import { LocalRealtimeSync } from "@/features/data/local-realtime-sync";
import { useSystemThemeSync } from "@/lib/theme";
import { guardMutations } from "@/lib/unsaved-work";

function makeQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        // Local data is cheap to re-read; keep it fresh but avoid refetch storms.
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: 1,
        // The backstop under realtime. A subscription cannot cover the time a
        // tab spent asleep or offline — the socket closes, reopens, and the
        // events in between are simply gone — and coming back to the window is
        // exactly when somebody is about to trust what is on it. `staleTime`
        // still gates this, so flicking between two tabs re-reads nothing; a
        // query that has been sitting there for half a minute does.
        refetchOnWindowFocus: true,
      },
      mutations: {
        onError: (error) => {
          console.error("[mutation] failed", error);
        },
      },
    },
  });
  // Every save the app makes asks before the tab closes while it is on its way.
  guardMutations(client.getMutationCache());
  return client;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  useSystemThemeSync();
  return (
    <QueryClientProvider client={queryClient}>
      <LocalRealtimeSync />
      <DataProviderContext>
        <AuthProviderContext>
          <TooltipPrimitive.Provider delayDuration={300} skipDelayDuration={200}>
            {children}
            <Toaster
              position="bottom-right"
              toastOptions={{
                classNames: {
                  toast: "!rounded-xl !border !border-border/70 !bg-popover !text-foreground !shadow-lg !text-[13px] !gap-3 !p-4",
                  description: "!text-muted-foreground",
                },
              }}
            />
            <ConnectionGuard />
            <NativeContextMenuGuard />
            <KeyboardInset />
          </TooltipPrimitive.Provider>
        </AuthProviderContext>
      </DataProviderContext>
    </QueryClientProvider>
  );
}
