import { prisma } from "@/lib/db";

/**
 * Problems the server sees, for the analytics page's "issues" section: a page
 * or API that crashed, and payments that could not start or did not match
 * their order. Never throws — reporting a problem must not cause another.
 */
export type ServerIssueType = "server_error" | "payment_issue";

export async function recordIssue(type: ServerIssueType, path: string | null, data: Record<string, string | number | null | undefined>) {
  try {
    await prisma.analyticsEvent.create({
      data: {
        type,
        path: path?.slice(0, 200) ?? null,
        data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 300) : v ?? null])),
      },
    });
  } catch (e) {
    console.error("[Analytics] issue not saved:", type, e);
  }
}
