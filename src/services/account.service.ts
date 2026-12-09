import { DatabaseOperationError } from "@/lib/errors";
import { sessionService } from "@/services/session.service";

async function remove(userId: string): Promise<void> {
  const adminClient = await sessionService.getAdminClient();
  const result = await adminClient.auth.admin.deleteUser(userId);
  if (result.error) {
    throw new DatabaseOperationError({ code: "AUTH_USER_DELETE_FAILED" });
  }
}

export const accountService = {
  remove,
};
