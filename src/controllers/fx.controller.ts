import { z } from "zod";
import { FxRateResource, type GetFxRateResponse } from "@/dto/fx";
import { parseInput } from "@/lib/validation";
import { fxRateQuerySchema } from "@/lib/validation-schemas";
import { fxService } from "@/services/fx.service";
import { sessionService } from "@/services/session.service";

async function getRate(rawInput: unknown): Promise<GetFxRateResponse> {
  await sessionService.getUserId();
  const request = parseInput(z.unknown().pipe(fxRateQuerySchema), rawInput);
  const result = await fxService.getRate(request);

  return {
    data: FxRateResource.from(result),
  };
}

export const fxController = {
  getRate,
};
