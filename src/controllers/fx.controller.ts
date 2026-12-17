import { z } from "zod";
import { FxRateResource, type GetFxRateResponse } from "@/dto/fx";
import { parseInput } from "@/lib/validation";
import { fxService } from "@/services/fx.service";
import { authSession } from "@/lib/auth/session";
import { FX_CONSTANTS } from "@/types";

async function getRate(rawInput: unknown): Promise<GetFxRateResponse> {
  await authSession.getUserId();
  const request = parseInput(
    z.object({
      from: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .transform((v: string): string => v.toUpperCase())
        .default(FX_CONSTANTS.DEFAULT_CURRENCY),
      to: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .transform((v: string): string => v.toUpperCase())
        .default(FX_CONSTANTS.DEFAULT_CURRENCY),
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
