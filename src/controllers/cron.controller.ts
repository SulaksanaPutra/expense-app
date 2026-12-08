import type { ActionResult, ApiResponse } from "@/dto/common";
import {
  type CycleResetRunOutput,
  type RunCycleResetCronRequest,
  runCycleResetCron,
} from "@/services/cron.service";

export async function runCycleResetCronController(
  request: RunCycleResetCronRequest = {},
): Promise<ActionResult<ApiResponse<CycleResetRunOutput>>> {
  const result = await runCycleResetCron(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data,
    },
  };
}
