"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Trash2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type {
  AccountGroupBalanceResource,
  DeleteAccountResponse,
} from "@/dto/account";
import { formatMinorUnits } from "@/utils/money";
import { parseJsonResponse } from "@/app/(app)/settings/utils/constants";

export interface AccountDangerZoneProps {
  balances: AccountGroupBalanceResource[];
  embedded?: boolean;
  groupCount?: number;
}

export function AccountDangerZone({
  balances,
  embedded = false,
  groupCount,
}: AccountDangerZoneProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const unsettledGroups = React.useMemo(
    () => balances.filter((b) => b.balanceCents !== 0),
    [balances],
  );

  const resolvedGroupCount = groupCount ?? balances.length;

  const blockedReason = React.useMemo(() => {
    if (unsettledGroups.length === 0) return undefined;
    const formattedList = unsettledGroups
      .map((g) => {
        const absFormatted = formatMinorUnits(
          Math.abs(g.balanceCents),
          g.baseCurrency,
        );
        const direction = g.balanceCents > 0 ? "owed to you" : "you owe";
        return `${g.groupName}: ${absFormatted} (${direction})`;
      })
      .join("; ");
    return `Account deletion is blocked due to unpaid group balances (${formattedList}). Settle all balances to zero first.`;
  }, [unsettledGroups]);

  const handleConfirmDelete = async () => {
    if (unsettledGroups.length > 0) return;
    setError(null);
    setIsDeleting(true);

    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
      });
      const payload = await parseJsonResponse<
        Partial<DeleteAccountResponse> & { error?: string }
      >(response);

      if (!response.ok) {
        setError(
          payload.error ||
            "Unable to delete your account while unsettled balances remain.",
        );
        setIsDeleting(false);
        return;
      }

      setConfirmOpen(false);
      router.push("/login");
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Network error while deleting account. Please try again.",
      );
      setIsDeleting(false);
    }
  };

  const confirmDialog = (
    <ConfirmDialog
      id="account-danger-zone-confirm-dialog"
      open={confirmOpen}
      onClose={() => {
        if (!isDeleting) setConfirmOpen(false);
      }}
      onConfirm={handleConfirmDelete}
      title="Delete LedgerSplit Account?"
      variant="danger"
      loading={isDeleting}
      confirmLabel="Delete Account"
      blockedReason={blockedReason}
      description={
        unsettledGroups.length > 0
          ? "Resolve the following unsettled group balances before deleting your account:"
          : "All of your groups have a zero net balance. Confirming will permanently delete your account."
      }
    >
      {error && (
        <AlertBanner
          id="account-danger-zone-error-banner"
          tone="error"
          title="Could not delete account"
          description={error}
        />
      )}

      {unsettledGroups.length > 0 && (
        <ul className="flex flex-col gap-2">
          {unsettledGroups.map((group) => (
            <li
              key={group.groupId}
              className="flex items-center justify-between gap-3 rounded-sm border border-hairline bg-canvas-parchment px-3 py-2 text-body-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">
                  {group.groupName}
                </p>
                <p className="text-label-sm text-ink-muted-48">
                  {group.balanceCents > 0
                    ? "Settlement surplus owed to you"
                    : "Outstanding balance owed"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={
                    group.balanceCents > 0
                      ? "font-semibold tabular-nums text-emerald-700"
                      : "font-semibold tabular-nums text-danger"
                  }
                >
                  {formatMinorUnits(group.balanceCents, group.baseCurrency)}
                </span>
                <Link
                  id={`danger-zone-unsettled-group-${group.groupId}-link`}
                  href={`/split-groups?group=${encodeURIComponent(group.groupId)}`}
                  className="text-xs font-medium text-primary hover:underline"
                  onClick={() => setConfirmOpen(false)}
                >
                  View
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  );

  if (embedded) {
    return (
      <div className="space-y-3 border-t border-divider-soft pt-4">
        <div className="text-label-sm font-bold uppercase tracking-wider text-danger">
          Danger Zone
        </div>
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="text-body-sm font-semibold text-on-surface">
              Delete Account
            </div>
            <p className="mt-0.5 text-label-sm leading-snug text-outline">
              Permanently delete your account and ledger history. Requires a
              zero net balance across{" "}
              {resolvedGroupCount > 0 ? (
                <>
                  all{" "}
                  <span className="tabular-nums">{resolvedGroupCount}</span>{" "}
                  {resolvedGroupCount === 1 ? "group" : "groups"}
                </>
              ) : (
                "all groups"
              )}
              .
            </p>
          </div>
          <Button
            id="settings-delete-account-button"
            type="button"
            variant="danger-soft"
            size="md"
            className="shrink-0"
            onClick={() => {
              setError(null);
              setConfirmOpen(true);
            }}
          >
            Delete Account
          </Button>
        </div>

        {unsettledGroups.length > 0 && (
          <AlertBanner
            id="account-danger-zone-embedded-unsettled-banner"
            tone="warning"
            title="Unpaid balances prevent account deletion"
            description={`You currently have unsettled balances in ${unsettledGroups.length} ${unsettledGroups.length === 1 ? "group" : "groups"}. Clear all balances before deleting your account.`}
          />
        )}

        {confirmDialog}
      </div>
    );
  }

  return (
    <section className="mx-auto w-full max-w-3xl py-2">
      <Card padding="lg" className="w-full">
        <CardHeader className="items-start">
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-label-sm font-semibold uppercase tracking-wider text-danger">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Account Departure</span>
            </div>
            <CardTitle>Delete Account</CardTitle>
            <CardDescription className="mt-1">
              Permanently delete your LedgerSplit account. Requires a zero net
              balance across every split group.
            </CardDescription>
          </div>
          <Button
            id="danger-zone-delete-account-button"
            type="button"
            variant="danger-soft"
            size="sm"
            leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setError(null);
              setConfirmOpen(true);
            }}
          >
            Delete Account
          </Button>
        </CardHeader>

        {unsettledGroups.length > 0 && (
          <div className="mt-4">
            <AlertBanner
              id="account-danger-zone-unsettled-banner"
              tone="warning"
              title="Unpaid balances prevent account deletion"
              description={`You currently have unsettled balances in ${unsettledGroups.length} ${unsettledGroups.length === 1 ? "group" : "groups"}. Clear all balances before deleting your account.`}
            />
          </div>
        )}
      </Card>

      {confirmDialog}
    </section>
  );
}
