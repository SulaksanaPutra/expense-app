import type { ActionResult } from "@/dto/common";
import type { SearchRequest, SearchResponse } from "@/dto/search";
import { searchWorkspace } from "@/services/search.service";

export async function searchWorkspaceController(
  request: SearchRequest = {},
): Promise<ActionResult<SearchResponse>> {
  const result = await searchWorkspace(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        groups: result.data.groups,
        expenses: result.data.expenses,
      },
    },
  };
}
