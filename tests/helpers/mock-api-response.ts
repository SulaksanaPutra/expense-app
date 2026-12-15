export function emptyCollectionResponse(): Response {
  return new Response(
    JSON.stringify({
      error: "Record not found.",
      code: "RECORD_NOT_FOUND",
    }),
    {
      status: 404,
      headers: { "Content-Type": "application/json" },
    },
  );
}
