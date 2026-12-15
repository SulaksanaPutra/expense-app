import { z } from "zod";
import {
  SettlementHandleResource,
  type CreateSettlementHandleResponse,
  type DeleteSettlementHandleResponse,
  type ListSettlementHandlesResponse,
  type UpdateSettlementHandleResponse,
} from "@/dto/settlement-handles";
import { parseInput } from "@/lib/validation";
import {
  createSettlementHandleSchema,
  settlementHandleIdSchema,
  updateSettlementHandleSchema,
} from "@/lib/validation-schemas";
import { sessionService } from "@/services/session.service";
import { settlementHandlesService } from "@/services/settlement-handles.service";
import { transactionsService } from "@/services/transactions.service";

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
    z.unknown().pipe(createSettlementHandleSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const created = await transactionsService.createSettlementHandleAtomic({
    userId,
    provider: request.provider,
    handle: request.handle,
    displayNote: request.displayNote,
    isDefault: request.isDefault,
  });

  return {
    data: SettlementHandleResource.from(created),
  };
}

async function update(
  rawInput: unknown,
): Promise<UpdateSettlementHandleResponse> {
  const request = parseInput(
    z.unknown().pipe(updateSettlementHandleSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const updated = await transactionsService.updateSettlementHandleAtomic({
    handleId: request.handleId,
    userId,
    provider: request.provider,
    handle: request.handle,
    displayNote: request.displayNote,
    clearDisplayNote: request.displayNote === null,
    isDefault: request.isDefault,
  });

  return {
    data: SettlementHandleResource.from(updated),
  };
}

async function remove(
  rawInput: unknown,
): Promise<DeleteSettlementHandleResponse> {
  const request = parseInput(
    z.unknown().pipe(settlementHandleIdSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const deleted = await settlementHandlesService.remove(
    request.handleId,
    userId,
  );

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
    z.unknown().pipe(settlementHandleIdSchema),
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
