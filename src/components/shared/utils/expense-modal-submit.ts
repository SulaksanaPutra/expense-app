import { fetchResponse } from "@/utils/http";
import type {
  CreateExpenseAdjustmentRequest,
  CreateExpenseAdjustmentResponse,
  ExpenseAdjustmentResource,
} from "@/dto/expense-adjustments";
import type {
  CreateExpenseRequest,
  CreateExpenseResponse,
  ExpenseResource,
  ExpenseSplitItemRequest,
  UpdateExpenseRequest,
  UpdateExpenseResponse,
} from "@/dto/expenses";
import type { UploadReceiptResponse } from "@/dto/receipts";
import { formatMinorUnits } from "@/utils/money";

export async function uploadReceiptFile(
  file: File,
  groupId: string,
): Promise<{ ok: true; receiptUrl: string } | { ok: false; error: string }> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("groupId", groupId);

  try {
    const res = await fetchResponse("/api/receipts", {
      method: "POST",
      body: formData,
    });
    const rawText = await res.text();
    let payload: (Partial<UploadReceiptResponse> & { error?: string }) | null =
      null;
    if (rawText) {
      try {
        payload = JSON.parse(rawText) as Partial<UploadReceiptResponse> & {
          error?: string;
        };
      } catch (parseErr) {
        console.warn(
          "[expense-modal-submit] Receipt response was not JSON:",
          parseErr,
        );
      }
    }
    const receiptUrl = payload?.data?.receiptUrl;
    if (res.ok && receiptUrl) {
      return { ok: true, receiptUrl };
    }
    return {
      ok: false,
      error:
        payload?.error || "Unable to upload receipt file. Please try again.",
    };
  } catch (err) {
    console.error("[expense-modal-submit] Receipt upload failed:", err);
    return {
      ok: false,
      error: "Unable to upload receipt file. Please try again.",
    };
  }
}

export async function submitExpenseAdjustment(params: {
  groupId: string;
  expenseId: string;
  paidBy: string;
  reason: string;
  deltaCents: number;
  currency?: string;
  splitMethod: ExpenseResource["splitMethod"];
  splitBreakdown: ExpenseSplitItemRequest[];
  idempotencyKey: string;
}): Promise<
  | { ok: true; adjustment: ExpenseAdjustmentResource }
  | { ok: false; error: string }
> {
  const body: CreateExpenseAdjustmentRequest = {
    groupId: params.groupId,
    expenseId: params.expenseId,
    paidBy: params.paidBy,
    reason: params.reason,
    deltaCents: params.deltaCents,
    currency: params.currency ?? "USD",
    splitMethod: params.splitMethod,
    splitBreakdown: params.splitBreakdown,
  };
  const response = await fetchResponse(
    `/api/expenses/${encodeURIComponent(params.expenseId)}/adjustments`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": params.idempotencyKey,
      },
      body: JSON.stringify(body),
    },
  );
  const payload =
    (await response.json()) as Partial<CreateExpenseAdjustmentResponse> & {
      error?: string;
    };
  if (!response.ok || !payload.data) {
    return {
      ok: false,
      error: payload.error || "Unable to save adjustment. Please try again.",
    };
  }
  return { ok: true, adjustment: payload.data };
}

export async function submitExpenseMutation(params: {
  isEditMode: boolean;
  expenseId?: string;
  groupId: string;
  paidBy: string;
  description: string;
  category: string;
  amountCents: number;
  currency: string;
  expenseDate: string;
  splitMethod: ExpenseResource["splitMethod"];
  splitBreakdown: ExpenseSplitItemRequest[];
  receiptUrl: string | null;
  idempotencyKey: string;
}): Promise<
  | {
      ok: true;
      expense: ExpenseResource;
      revisionId?: string | null;
      notificationCount?: number;
    }
  | { ok: false; error: string }
> {
  const endpoint =
    params.isEditMode && params.expenseId
      ? `/api/expenses/${encodeURIComponent(params.expenseId)}`
      : "/api/expenses";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (!params.isEditMode) {
    headers["Idempotency-Key"] = params.idempotencyKey;
  }

  const body: CreateExpenseRequest | UpdateExpenseRequest =
    params.isEditMode && params.expenseId
      ? {
          groupId: params.groupId,
          expenseId: params.expenseId,
          paidBy: params.paidBy,
          description: params.description,
          category: params.category,
          amountCents: params.amountCents,
          expenseDate: params.expenseDate,
          splitMethod: params.splitMethod,
          splitBreakdown: params.splitBreakdown,
          receiptUrl: params.receiptUrl,
        }
      : {
          groupId: params.groupId,
          paidBy: params.paidBy,
          description: params.description,
          category: params.category,
          amountCents: params.amountCents,
          currency: params.currency,
          expenseDate: params.expenseDate,
          splitMethod: params.splitMethod,
          splitBreakdown: params.splitBreakdown,
          receiptUrl: params.receiptUrl,
        };

  const response = await fetchResponse(endpoint, {
    method: params.isEditMode ? "PATCH" : "POST",
    headers,
    body: JSON.stringify(body),
  });

  const payload = (await response.json()) as Partial<
    CreateExpenseResponse | UpdateExpenseResponse
  > & {
    meta?: { revisionId?: string | null; notificationCount?: number };
    error?: string;
  };

  if (!response.ok || !payload.data) {
    return {
      ok: false,
      error: payload.error || "Unable to save expense. Please try again.",
    };
  }

  return {
    ok: true,
    expense: payload.data,
    revisionId: payload.meta?.revisionId ?? null,
    notificationCount: payload.meta?.notificationCount ?? 0,
  };
}

export async function executeExpenseModalSubmit(params: {
  isEditMode: boolean;
  isAdjustmentMode: boolean;
  expense: ExpenseResource | null;
  groupId: string;
  paidBy: string;
  trimmedDescription: string;
  category: string;
  expenseDate: string;
  effectiveBaseAmountCents: number;
  baseCurrency: string;
  parsedInputAmountCents: number | null;
  isForeignEntry: boolean;
  effectiveEntryCurrency: string;
  splitMethod: ExpenseResource["splitMethod"];
  splitBreakdown: ExpenseSplitItemRequest[];
  attachedFile: File | null;
  existingReceiptUrl: string | null;
  cachedUpload: { file: File; receiptUrl: string } | null;
  idempotencyKey: string;
}): Promise<
  | { kind: "receipt-error"; error: string }
  | {
      kind: "server-error";
      error: string;
      uploaded?: { file: File; receiptUrl: string };
    }
  | { kind: "adjustment-saved"; adjustment: ExpenseAdjustmentResource }
  | {
      kind: "expense-saved";
      expense: ExpenseResource;
      revisionId?: string | null;
      notificationCount?: number;
    }
> {
  let receiptUrl: string | null = params.existingReceiptUrl;
  let uploaded = params.cachedUpload ?? undefined;

  if (params.attachedFile) {
    if (params.cachedUpload?.file === params.attachedFile) {
      receiptUrl = params.cachedUpload.receiptUrl;
    } else {
      const uploadResult = await uploadReceiptFile(
        params.attachedFile,
        params.groupId,
      );
      if (!uploadResult.ok) {
        return { kind: "receipt-error", error: uploadResult.error };
      }
      receiptUrl = uploadResult.receiptUrl;
      uploaded = { file: params.attachedFile, receiptUrl };
    }
  }

  const resolvedDescription =
    params.isForeignEntry &&
    params.parsedInputAmountCents &&
    params.parsedInputAmountCents > 0
      ? `${params.trimmedDescription} (Paid ${formatMinorUnits(params.parsedInputAmountCents, params.effectiveEntryCurrency)})`.slice(
          0,
          200,
        )
      : params.trimmedDescription;

  if (params.isAdjustmentMode && params.expense) {
    const adjResult = await submitExpenseAdjustment({
      groupId: params.groupId,
      expenseId: params.expense.id,
      paidBy: params.paidBy,
      reason: resolvedDescription,
      deltaCents: params.effectiveBaseAmountCents,
      currency: params.expense.currency || params.baseCurrency,
      splitMethod: params.splitMethod,
      splitBreakdown: params.splitBreakdown,
      idempotencyKey: params.idempotencyKey,
    });
    if (!adjResult.ok) {
      return { kind: "server-error", error: adjResult.error, uploaded };
    }
    return { kind: "adjustment-saved", adjustment: adjResult.adjustment };
  }

  const resolvedExpenseDate =
    params.isEditMode &&
    params.expense &&
    params.expense.expenseDate.slice(0, 10) === params.expenseDate
      ? params.expense.expenseDate
      : `${params.expenseDate}T12:00:00.000Z`;

  const result = await submitExpenseMutation({
    isEditMode: params.isEditMode,
    expenseId: params.expense?.id,
    groupId: params.groupId,
    paidBy: params.paidBy,
    description: resolvedDescription,
    category: params.category,
    amountCents: params.effectiveBaseAmountCents,
    currency: params.baseCurrency,
    expenseDate: resolvedExpenseDate,
    splitMethod: params.splitMethod,
    splitBreakdown: params.splitBreakdown,
    receiptUrl,
    idempotencyKey: params.idempotencyKey,
  });

  if (!result.ok) {
    return { kind: "server-error", error: result.error, uploaded };
  }

  return {
    kind: "expense-saved",
    expense: result.expense,
    revisionId: result.revisionId,
    notificationCount: result.notificationCount,
  };
}
