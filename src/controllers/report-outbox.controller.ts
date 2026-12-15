import { z } from "zod";
import {
  ReportOutboxRunResource,
  type RunReportOutboxCronResponse,
} from "@/dto/report-outbox";
import { AccessDeniedError } from "@/lib/errors";
import { safeCompareSecret } from "@/lib/security/timing-safe";
import { parseInput } from "@/lib/validation";
import { reportOutboxService } from "@/services/report-outbox.service";
import { REPORT_OUTBOX_ERROR_CODES } from "@/types";

async function runCron(
  rawInput: unknown = {},
): Promise<RunReportOutboxCronResponse> {
  const request = parseInput(
    z.object({
      bearerToken: z.string().nullable().optional(),
      batchSize: z.coerce.number().int().positive().max(500).optional(),
      leaseTimeoutSeconds: z.coerce
        .number()
        .int()
        .positive()
        .max(3600)
        .optional(),
    }),
    rawInput,
  );

  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  const bearerToken = request.bearerToken?.trim() ?? "";
  if (
    !cronSecret ||
    !bearerToken ||
    !safeCompareSecret(bearerToken, cronSecret)
  ) {
    throw new AccessDeniedError({
      code: REPORT_OUTBOX_ERROR_CODES.INVALID_CRON_SECRET,
    });
  }

  const result = await reportOutboxService.processBatchAtomic({
    batchSize: request.batchSize ?? 100,
    leaseTimeoutSeconds: request.leaseTimeoutSeconds ?? 300,
  });

  return {
    data: ReportOutboxRunResource.from(result),
  };
}

export const reportOutboxController = {
  runCron,
};
