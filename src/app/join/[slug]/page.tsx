import { JoinGroupClient } from "@/components/split-groups/JoinGroupClient";
import { getAuthenticatedUser } from "@/lib/auth/guards";
import { loadGroupInvitePreview } from "@/services/groups";

export const dynamic = "force-dynamic";

interface JoinGroupPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function JoinGroupPage({
  params,
  searchParams,
}: JoinGroupPageProps) {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;
  const rawToken = resolvedSearchParams.token;
  const token =
    typeof rawToken === "string"
      ? rawToken
      : Array.isArray(rawToken) && typeof rawToken[0] === "string"
        ? rawToken[0]
        : "";

  const user = await getAuthenticatedUser();
  const preview = await loadGroupInvitePreview({
    slug,
    token,
    currentUserId: user?.id ?? null,
  });

  if (!preview.ok) {
    return (
      <main className="flex min-h-screen w-full items-center justify-center bg-canvas-parchment px-4 py-12">
        <JoinGroupClient
          state={{
            status: "invalid",
            code: preview.code,
            message: preview.message,
            slug,
            isAuthenticated: Boolean(user),
          }}
        />
      </main>
    );
  }

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-canvas-parchment px-4 py-12">
      <JoinGroupClient
        state={{
          status: "valid",
          invite: preview.invite,
          token,
          isAuthenticated: Boolean(user),
          userEmail: user?.email ?? null,
        }}
      />
    </main>
  );
}
