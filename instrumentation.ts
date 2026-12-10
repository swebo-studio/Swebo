import type { Instrumentation } from "next";

/**
 * Every server-side crash — a page that failed to render, an API route that
 * threw — goes to the analytics page's issues list as well as the logs.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  // Prisma runs only in the Node.js runtime
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordIssue } = await import("@/lib/siteIssues");
  const error = err as Error & { digest?: string };
  await recordIssue("server_error", request.path.split("?")[0], {
    message: error.message,
    digest: error.digest,
    route: context.routePath,
    kind: context.routeType,
  });
};
