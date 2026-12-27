"use client";

import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import { ChevronsLeft, Layers } from "lucide-react";
import { AvatarStack } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import type { AvatarStackMemberProps } from "@/components/ui/avatar";
import type { SelectOptionProps } from "@/components/ui/select";
import { cn } from "@/utils/cn";

export interface SidebarActiveGroupCardProps {
  idPrefix: string;
  collapsed: boolean;
  isMobile: boolean;
  activeGroup:
    | (ReturnType<typeof composeShellState>["groups"][number] & {
        members?: Array<{
          id: string;
          fullName: string;
          email?: string;
          avatarUrl?: string | null;
          sharePercentage?: number;
          shareUnits?: number;
        }>;
        allowAnyMemberAddExpense?: boolean;
        requireReceiptOver100?: boolean;
      })
    | null;
  activeGroupId: string;
  groupOptions: SelectOptionProps[];
  splitPillText: string;
  displayMembers: AvatarStackMemberProps[];
  onSelectGroup: (groupId: string) => void;
  onExpandSidebar: () => void;
  onToggleCollapse: () => void;
}

export function SidebarActiveGroupCard({
  idPrefix,
  collapsed,
  isMobile,
  activeGroup,
  activeGroupId,
  groupOptions,
  splitPillText,
  displayMembers,
  onSelectGroup,
  onExpandSidebar,
  onToggleCollapse,
}: SidebarActiveGroupCardProps) {
  return (
    <div className="flex flex-col">
      <span role="status" aria-live="polite" className="sr-only">
        Active group: {activeGroup ? activeGroup.name : "All Groups"}
      </span>
      {collapsed ? (
        <Button
          key="sidebar-group-collapsed"
          id={`${idPrefix}-active-group-expand-button`}
          type="button"
          variant="icon-circle"
          size="md"
          aria-label={`Active group: ${activeGroup ? activeGroup.name : "All Groups"}`}
          title={activeGroup ? activeGroup.name : "All Groups"}
          onClick={onExpandSidebar}
          className="mb-2 self-center motion-panel-swap"
        >
          <Layers
            className="h-4 w-4 text-primary-container"
            aria-hidden="true"
          />
        </Button>
      ) : (
        <Card
          key="sidebar-group-expanded"
          variant="sub-card"
          padding="none"
          data-tour={!isMobile ? "active-group-switcher" : undefined}
          className={cn(
            "mb-2 flex flex-col gap-2.5 rounded-panel border-outline-variant/60 bg-surface-container-low p-3 motion-panel-swap",
            isMobile && "motion-drawer-item motion-drawer-delay-4",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-label-sm uppercase tracking-wider text-on-surface-variant">
              ACTIVE GROUP
            </span>
            <Badge
              tone="info"
              size="sm"
              className="border-outline-variant/60 bg-surface-container-lowest px-2 py-0.5 text-label-sm font-semibold text-primary-container tabular-nums"
            >
              {splitPillText}
            </Badge>
          </div>
          <Select
            id={`${idPrefix}-active-group-select`}
            aria-label="Active Group"
            variant="pill-select"
            menuPlacement="top"
            options={groupOptions}
            value={activeGroupId}
            onChange={onSelectGroup}
            className="h-9 bg-surface-container-lowest px-3 text-body-sm font-semibold text-on-surface"
          />
          {displayMembers.length > 0 && (
            <div className="flex items-center pt-0.5">
              <AvatarStack members={displayMembers} max={2} size="sm" />
            </div>
          )}
        </Card>
      )}

      {!isMobile && (
        <Button
          id="sidebar-collapse-toggle-button"
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          onClick={onToggleCollapse}
          className={cn(
            "h-9 text-body-sm text-outline hover:bg-surface-container-low hover:text-on-surface",
            collapsed ? "w-10 self-center px-0" : "w-full justify-center",
          )}
          leftIcon={
            <ChevronsLeft
              className={cn(
                "h-4 w-4 shrink-0 motion-chevron-spring",
                collapsed && "rotate-180",
              )}
              aria-hidden="true"
            />
          }
        >
          <span
            aria-hidden={collapsed || undefined}
            className={cn(
              "motion-sidebar-label overflow-hidden whitespace-nowrap",
              collapsed
                ? "pointer-events-none max-w-0 -translate-x-1 opacity-0"
                : "max-w-36 translate-x-0 opacity-100",
            )}
          >
            Collapse Sidebar
          </span>
        </Button>
      )}
    </div>
  );
}
