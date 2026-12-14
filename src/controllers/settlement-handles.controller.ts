import { z } from "zod";
import {
  SettlementHandleResource,
  type CreateSettlementHandleResponse,
  type DeleteSettlementHandleResponse,
  type ListSettlementHandlesResponse,
  type UpdateSettlementHandleResponse,
} from "@/dto/settlement-handles";
import { parseInput } from "@/lib/validation";
import { sessionService } from "@/services/session.service";
import { settlementHandlesService } from "@/services/settlement-handles.service";
import { transactionsService } from "@/services/transactions.service";
import { SETTLEMENT_HANDLE_PROVIDER } from "@/types";

async function list(): Promise<ListSettlementHandlesResponse> {
  const userId = await sessionService.getUserId();
  const handles = await settlementHandlesService.listByUser(userId);

  return {
    data: SettlementHandleResource.fromMany(handles),
    meta: { totalCount: handles.length },
  };
}

async function create(
  rawInput: unknown,
): Promise<CreateSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      provider: z.enum([
        SETTLEMENT_HANDLE_PROVIDER.VENMO,
        SETTLEMENT_HANDLE_PROVIDER.ZELLE,
        SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
        SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
        SETTLEMENT_HANDLE_PROVIDER.WISE,
        SETTLEMENT_HANDLE_PROVIDER.REVOLUT,
        SETTLEMENT_HANDLE_PROVIDER.BANK_TRANSFER,
        SETTLEMENT_HANDLE_PROVIDER.CUSTOM,
      ]),
      handle: z.string().trim().min(1).max(120),
      displayNote: z.string().trim().max(120).nullable().optional(),
      isDefault: z.boolean().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const created = await settlementHandlesService.create(userId, {
    ...request,
    isDefault: false,
  });

  if (request.isDefault) {
    await transactionsService.setDefaultSettlementHandle({
      handleId: created.id,
    });
    const updated = await settlementHandlesService.getById(created.id, userId);
    return {
      data: SettlementHandleResource.from(updated),
    };
  }

  return {
    data: SettlementHandleResource.from(created),
  };
}

async function update(
  rawInput: unknown,
): Promise<UpdateSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      handleId: z.uuid(),
      provider: z
        .enum([
          SETTLEMENT_HANDLE_PROVIDER.VENMO,
          SETTLEMENT_HANDLE_PROVIDER.ZELLE,
          SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
          SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
          SETTLEMENT_HANDLE_PROVIDER.WISE,
          SETTLEMENT_HANDLE_PROVIDER.REVOLUT,
          SETTLEMENT_HANDLE_PROVIDER.BANK_TRANSFER,
          SETTLEMENT_HANDLE_PROVIDER.CUSTOM,
        ])
        .optional(),
      handle: z.string().trim().min(1).max(120).optional(),
      displayNote: z.string().trim().max(120).nullable().optional(),
      isDefault: z.boolean().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const updated = await settlementHandlesService.update(
    request.handleId,
    userId,
    {
      provider: request.provider,
      handle: request.handle,
      displayNote: request.displayNote,
      isDefault: request.isDefault === false ? false : undefined,
    },
  );

  if (request.isDefault === true) {
    await transactionsService.setDefaultSettlementHandle({
      handleId: request.handleId,
    });
    const refreshed = await settlementHandlesService.getById(
      request.handleId,
      userId,
    );
    return {
      data: SettlementHandleResource.from(refreshed),
    };
  }

  return {
    data: SettlementHandleResource.from(updated),
  };
}

async function remove(
  rawInput: unknown,
): Promise<DeleteSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      handleId: z.uuid(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const deleted = await settlementHandlesService.remove(
    request.handleId,
    userId,
  );

  if (deleted.is_default) {
    const fallbackHandle = await settlementHandlesService.findFirstByUser(userId);
    if (fallbackHandle && !fallbackHandle.is_default) {
      await transactionsService.setDefaultSettlementHandle({
        handleId: fallbackHandle.id,
      });
    }
  }

  return {
    data: {
      deletedHandleId: deleted.id,
    },
  };
}

async function setDefault(
  rawInput: unknown,
): Promise<UpdateSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      handleId: z.uuid(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await settlementHandlesService.getById(request.handleId, userId);
  await transactionsService.setDefaultSettlementHandle({
    handleId: request.handleId,
  });
  const updated = await settlementHandlesService.getById(
    request.handleId,
    userId,
  );

  return {
    data: SettlementHandleResource.from(updated),
  };
}

export const settlementHandlesController = {
  list,
  create,
  update,
  remove,
  setDefault,
};
