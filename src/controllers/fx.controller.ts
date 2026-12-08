import { z } from "zod";
import { FxRateResource, type GetFxRateResponse } from "@/dto/fx";
import { parseInput } from "@/lib/validation";
import { fxService } from "@/services/fx.service";

async function getRate(rawInput: unknown): Promise<GetFxRateResponse> {
  const request = parseInput(
    z.object({
      from: z.string().min(3).max(3).default("USD"),
      to: z.string().min(3).max(3).default("USD"),
    }),
    rawInput,
  );
  const result = await fxService.getRate(request);

  return {
    data: FxRateResource.from(result),
  };
}

export const fxController = {
  getRate,
};
