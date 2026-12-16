"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Globe,
  Landmark,
  Pencil,
  Plus,
  Send,
  Trash2,
  Wallet,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dropdown } from "@/components/ui/select";
import type { DropdownItemProps } from "@/components/ui/select";
import { InfoNote } from "@/components/ui/info-note";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import { cn } from "@/utils/cn";
import { PROVIDER_LABELS } from "@/app/(app)/settings/utils/constants";

export interface SettlementHandlesCardProps {
  handles: SettlementHandleResource[];
  busyHandleId?: string | null;
  onAddHandle: () => void;
  onEditHandle: (handle: SettlementHandleResource) => void;
  onSetDefault: (handle: SettlementHandleResource) => void;
  onDeleteHandle: (handle: SettlementHandleResource) => void;
}

const PROVIDER_ICON_STYLE: Record<
  SettlementHandleResource["provider"],
  { container: string; icon: React.ReactNode; handleClassName: string }
> = {
  VENMO: {
    container: "bg-primary/10 text-primary",
    icon: <Send className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "font-mono",
  },
  ZELLE: {
    container: "bg-purple-100 text-violet-700",
    icon: <Zap className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "tabular-nums",
  },
  CASH_APP: {
    container: "bg-emerald-50 text-emerald-800",
    icon: <DollarSign className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "font-mono",
  },
  PAYPAL: {
    container: "bg-sky-50 text-sky-700",
    icon: <CreditCard className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "font-mono",
  },
  WISE: {
    container: "bg-teal-50 text-teal-700",
    icon: <Globe className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "font-mono",
  },
  REVOLUT: {
    container: "bg-indigo-50 text-indigo-700",
    icon: <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "font-mono",
  },
  BANK_TRANSFER: {
    container: "bg-slate-100 text-slate-700",
    icon: <Landmark className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "tabular-nums",
  },
  CUSTOM: {
    container: "bg-amber-50 text-amber-700",
    icon: <Wallet className="h-5 w-5" aria-hidden="true" />,
    handleClassName: "font-mono",
  },
};

export function SettlementHandlesCard({
  handles,
  busyHandleId = null,
  onAddHandle,
  onEditHandle,
  onSetDefault,
  onDeleteHandle,
}: SettlementHandlesCardProps) {
  return (
    <Card
      variant="section"
      padding="md"
      className="space-y-4"
      data-testid="settlement-handles-card"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
          Settlement Handles
        </h2>
        <Button
          id="settlement-handles-add-button"
          type="button"
          variant="secondary"
          size="sm"
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          onClick={onAddHandle}
        >
          Add Handle
        </Button>
      </div>

      <p className="text-xs leading-relaxed text-outline">
        Shown to peers on Settle Up links. LedgerSplit never stores card numbers
        or processes payouts.
      </p>

      <InfoNote tone="info" className="mb-3">
        Your payment handles are visible only to members of your shared groups
        so they can settle up faster.
      </InfoNote>

      {handles.length === 0 ? (
        <Card
          variant="sub-card"
          padding="sm"
          className="flex flex-col items-start gap-3 rounded-panel"
        >
          <p className="text-body-sm text-on-surface-variant">
            No settlement handles configured yet. Add a bank transfer, PayPal,
            Wise, Venmo, or custom local payout method so peers can settle up
            easily.
          </p>
        </Card>
      ) : (
        <div className="space-y-3 pt-1">
          {handles.map((item) => {
            const style = PROVIDER_ICON_STYLE[item.provider];
            const providerLabel = PROVIDER_LABELS[item.provider];
            const isRowBusy = busyHandleId === item.id;

            const menuItems: DropdownItemProps[] = [
              {
                id: "set-default",
                label: "Set as Default",
                icon: <CheckCircle2 className="h-3.5 w-3.5 text-outline" />,
                disabled: item.isDefault || isRowBusy,
                onSelect: () => onSetDefault(item),
              },
              {
                id: "edit",
                label: "Edit Handle",
                icon: <Pencil className="h-3.5 w-3.5 text-outline" />,
                disabled: isRowBusy,
                onSelect: () => onEditHandle(item),
              },
              {
                id: "divider",
                separator: true,
              },
              {
                id: "delete",
                label: "Delete",
                icon: <Trash2 className="h-3.5 w-3.5 text-danger" />,
                danger: true,
                disabled: isRowBusy,
                onSelect: () => onDeleteHandle(item),
              },
            ];

            return (
              <div
                key={item.id}
                data-testid={`settlement-handle-row-${item.id}`}
                data-default={item.isDefault ? "true" : "false"}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-panel border p-4 transition-colors",
                  item.isDefault
                    ? "border-primary/20 bg-primary/10"
                    : "border-hairline bg-surface-pearl",
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                      style.container,
                    )}
                  >
                    {style.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-on-surface">
                        {providerLabel}
                      </span>
                      {item.isDefault && (
                        <Badge tone="success" size="sm">
                          Default
                        </Badge>
                      )}
                    </div>
                    <p
                      className={cn(
                        "mt-0.5 truncate text-body-sm text-on-surface-variant",
                        style.handleClassName,
                      )}
                    >
                      {item.handle}
                    </p>
                    {item.displayNote && (
                      <p className="mt-0.5 truncate text-label-sm text-outline">
                        {item.displayNote}
                      </p>
                    )}
                  </div>
                </div>

                <Dropdown
                  id={`settlement-handle-actions-${item.id}`}
                  items={menuItems}
                  variant="action-menu"
                  align="right"
                  disabled={isRowBusy}
                  triggerAriaLabel={`Actions for ${providerLabel} ${item.handle}`}
                />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
