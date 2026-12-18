"use client";

import * as React from "react";
import { cn } from "@/utils/cn";
import { useActiveGroup } from "./active-group-context";
import { SidebarContent } from "./sidebar-content";

export { MobileDrawer, type MobileDrawerProps } from "./mobile-drawer";

export function Sidebar() {
  const { sidebarCollapsed } = useActiveGroup();

  return (
    <aside
      data-testid="desktop-sidebar"
      data-collapsed={sidebarCollapsed ? "true" : "false"}
      aria-label="Sidebar navigation"
      className={cn(
        "hidden shrink-0 overflow-x-hidden border-r border-outline-variant/60 bg-surface-container-lowest motion-transition-sidebar motion-reduce:transition-none lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-dvh lg:flex-col",
        sidebarCollapsed ? "w-18" : "w-62",
      )}
    >
      <SidebarContent collapsed={sidebarCollapsed} />
    </aside>
  );
}
