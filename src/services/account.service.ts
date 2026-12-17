import { DatabaseOperationError, ERROR_DETAIL_CODES } from "@/lib/errors";
import { authSession } from "@/lib/auth/session";

async function remove(userId: string): Promise<void> {
  const adminClient = await authSession.getAdminClient();
  const result = await adminClient.auth.admin.deleteUser(userId);
  if (result.error) {
    throw new DatabaseOperationError({
      code: ERROR_DETAIL_CODES.AUTH_USER_DELETE_FAILED,
    });
  }
}

export const accountService = {
  remove,
};
