import { getGroupInvitePreviewController } from "@/controllers/group-invites.controller";
import { JoinGroupClient } from "./components/JoinGroupClient";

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

  const previewRes = await getGroupInvitePreviewController(slug, token);
  const preview = previewRes.ok
    ? previewRes.data.data
    : {
        status: "invalid" as const,
        code: previewRes.code ?? "INVALID_TOKEN",
        message: previewRes.error,
        slug,
        isAuthenticated: false,
        userEmail: null,
      };

  if (preview.status === "invalid" || !preview.invite) {
    return (
      <main className="flex min-h-screen w-full items-center justify-center bg-canvas-parchment px-4 py-12">
        <JoinGroupClient
          state={{
            status: "invalid",
            code: preview.code ?? "INVALID_TOKEN",
            message: preview.message ?? "This invite link is invalid.",
            slug,
            isAuthenticated: preview.isAuthenticated,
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
          isAuthenticated: preview.isAuthenticated,
          userEmail: preview.userEmail,
        }}
      />
    </main>
  );
}
