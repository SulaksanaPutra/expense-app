import { notFound, redirect } from "next/navigation";
import {
  NotFoundError,
  RecordNotFoundError,
  UnauthenticatedError,
  UnauthorizedError,
} from "@/lib/errors";

export function handleSsrError(err: unknown): never {
  if (err instanceof UnauthenticatedError || err instanceof UnauthorizedError) {
    redirect("/login");
  }
  if (err instanceof RecordNotFoundError || err instanceof NotFoundError) {
    notFound();
  }
  throw err;
}
