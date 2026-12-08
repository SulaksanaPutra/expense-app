import type { ActionResult } from "@/dto/common";
import type { GetFxRateRequest, GetFxRateResponse } from "@/dto/fx";
import { getFxRate } from "@/services/fx.service";

export async function getFxRateController(
  request: GetFxRateRequest,
): Promise<ActionResult<GetFxRateResponse>> {
  const result = await getFxRate(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        from: result.data.from,
        to: result.data.to,
        rate: result.data.rate,
        source: result.data.source,
        isFallback: result.data.isFallback,
      },
    },
  };
}
