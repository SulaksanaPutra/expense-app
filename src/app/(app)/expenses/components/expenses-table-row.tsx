"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import {
  CheckCircle2,
  Eye,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { getSettlementDebtKey } from "@/components/shared/record-settlement-modal";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Dropdown } from "@/components/ui/select";
import { TableCell, TableRow } from "@/components/ui/table";
import type { DropdownItemProps } from "@/components/ui/select";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import { formatMinorUnits } from "@/utils/money";
import {
  formatShortDate,
  formatSplitLabel,
  getExpenseCategoryVisual,
} from "@/app/(app)/expenses/utils/expenses-category-visuals";
import {
  getExpensePermissions,
  getUserShareCents,
} from "@/app/(app)/expenses/utils/expenses-rollup";

export interface ExpensesTableRowProps {
  expense: ExpenseResource;
  group?: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay?: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupResource["currentUserRole"];
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      avatarUrl?: string | null;
      status: GroupMemberResource["status"];
    }>;
  };
  currentUserId: string;
  isSettled: boolean;
  isHighlighted: boolean;
  settleableDebts: GroupDebtResource[];
  onInspectExpense: (exp: ExpenseResource) => void;
  onEditExpense: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  onSettleDebtKey: (debtKey: string) => void;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
}

export function ExpensesTableRow({
  expense: exp,
  group,
  currentUserId,
  isSettled,
  isHighlighted,
  settleableDebts,
  onInspectExpense,
  onEditExpense,
  onAdjustExpense,
  onSettleDebtKey,
  onRequestDeleteExpense,
}: ExpensesTableRowProps) {
  const myShareCents = getUserShareCents(exp, currentUserId);
  const isUserPayer = exp.paidBy === currentUserId;
  const netOwedToUser = isUserPayer ? exp.amountCents - myShareCents : 0;

  const { canEdit, canLogAdjustment } = getExpensePermissions({
    expense: exp,
    group,
    currentUserId,
  });

  const groupSettleableDebts = settleableDebts.filter(
    (d) => d.groupId === exp.groupId,
  );
  const preferredDebt =
    groupSettleableDebts.length > 0
      ? (groupSettleableDebts.find(
          (d) =>
            (d.payerId === currentUserId && d.recipientId === exp.paidBy) ||
            (d.recipientId === currentUserId && d.payerId === exp.paidBy),
        ) ?? groupSettleableDebts[0])
      : null;

  const rowMenuItems: DropdownItemProps[] = [
    {
      id: "inspect",
      label: "View Split Details",
      icon: <Eye className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: () => onInspectExpense(exp),
    },
  ];

  if (canEdit) {
    rowMenuItems.push({
      id: "edit",
      label: "Edit Expense",
      icon: <Pencil className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: () => onEditExpense(exp),
    });
  } else if (canLogAdjustment) {
    rowMenuItems.push({
      id: "adjust",
      label: "Log Adjustment",
      icon: <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: () => onAdjustExpense(exp),
    });
  }

  if (preferredDebt) {
    rowMenuItems.push({
      id: "settle",
      label: "Settle Group Balance",
      icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: () => onSettleDebtKey(getSettlementDebtKey(preferredDebt)),
    });
  }

  if (canEdit) {
    rowMenuItems.push(
      { id: "delete-divider", separator: true },
      {
        id: "delete",
        label: "Delete Expense",
        danger: true,
        icon: <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />,
        onSelect: () => onRequestDeleteExpense(exp),
      },
    );
  }

  const shareDisplay = isUserPayer
    ? netOwedToUser > 0
      ? `+${formatMinorUnits(netOwedToUser, exp.currency)}`
      : formatMinorUnits(0, exp.currency)
    : myShareCents > 0
      ? `-${formatMinorUnits(myShareCents, exp.currency)}`
      : formatMinorUnits(0, exp.currency);

  const shareColorClass = isUserPayer
    ? netOwedToUser > 0
      ? "text-emerald-700"
      : "text-outline"
    : myShareCents > 0
      ? "text-danger"
      : "text-outline";

  const { Icon, iconColor } = getExpenseCategoryVisual(exp.category);
  const payerFullName = exp.payer.fullName;
  const groupName = group?.name ?? "Group";

  return (
    <TableRow
      id={`expense-row-${exp.id}`}
      data-testid={`expense-row-${exp.id}`}
      aria-label={`${exp.description} (${groupName})`}
      onClick={() => onInspectExpense(exp)}
      className={isHighlighted ? "motion-row-highlight" : undefined}
    >
      <TableCell className="whitespace-nowrap py-3 pl-3.5 pr-2 text-xs font-medium text-outline tabular-nums">
        {formatShortDate(exp.expenseDate)}
      </TableCell>
      <TableCell className="min-w-28 max-w-40 px-2 py-3">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-semibold text-ink">
            {exp.description}
          </span>
        </div>
        <div className="truncate text-xs text-outline">{groupName}</div>
      </TableCell>
      <TableCell className="whitespace-nowrap px-2 py-3">
        <Badge
          tone="neutral"
          size="sm"
          className="bg-surface-pearl text-on-surface-variant"
        >
          <Icon
            className={`h-3 w-3 shrink-0 ${iconColor}`}
            aria-hidden={true}
          />
          <span>{exp.category}</span>
        </Badge>
      </TableCell>
      <TableCell className="whitespace-nowrap px-2 py-3">
        <div className="flex items-center gap-2">
          <Avatar
            name={payerFullName}
            userId={exp.paidBy}
            src={exp.payer.avatarUrl}
            size="sm"
          />
          <span
            title={isUserPayer ? "You" : payerFullName}
            className="max-w-28 truncate font-medium text-ink"
          >
            {isUserPayer ? "You" : payerFullName}
          </span>
        </div>
      </TableCell>
      <TableCell className="max-w-28 truncate whitespace-nowrap px-2 py-3 text-xs font-medium text-on-surface-variant">
        {formatSplitLabel(exp.splitMethod, exp.splitBreakdown, currentUserId)}
      </TableCell>
      <TableCell className="whitespace-nowrap px-2 py-3 text-right tabular-nums">
        <div className={`font-semibold ${shareColorClass}`}>{shareDisplay}</div>
        <div className="text-label-sm font-normal text-outline tabular-nums">
          Total {formatMinorUnits(exp.amountCents, exp.currency)}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap px-2 py-3 text-center">
        {exp.isLocked ? (
          <Badge tone="neutral" size="sm">
            <Lock className="h-3 w-3" aria-hidden="true" />
            LOCKED
          </Badge>
        ) : isSettled ? (
          <Badge tone="success" size="sm">
            Settled
          </Badge>
        ) : (
          <Badge tone="warning" size="sm">
            Pending
          </Badge>
        )}
      </TableCell>
      <TableCell
        id={`expense-row-action-cell-${exp.id}`}
        aria-label={`Row actions for ${exp.description}`}
        className="whitespace-nowrap py-3 pl-1.5 pr-3 text-center"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Dropdown
          id={`expense-row-action-${exp.id}`}
          variant="action-menu"
          align="right"
          triggerAriaLabel={`Actions for ${exp.description}`}
          items={rowMenuItems}
        />
      </TableCell>
    </TableRow>
  );
}
