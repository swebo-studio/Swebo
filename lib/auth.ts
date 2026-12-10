import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/db";

/** A code gets this many tries; then the admin has to ask for a new one. */
const MAX_OTP_ATTEMPTS = 5;

/**
 * "admin" sees the whole admin. "analytics" (e.g. the ad manager) sees only
 * /admin/analytics. A session from before roles existed carries none and is a
 * full admin, as it was when it was issued.
 */
export type AdminRole = "admin" | "analytics";

const nextAuth = NextAuth({
  pages: { signIn: "/admin-login" },
  session: { strategy: "jwt" },
  providers: [
    Credentials({
      credentials: {
        phone: { label: "Phone", type: "text" },
        code: { label: "Code", type: "text" },
      },
      async authorize(credentials) {
        const phone = (credentials?.phone as string)?.replace(/\D/g, "").replace(/^972/, "0");
        const code = credentials?.code as string;
        if (!phone || !code) return null;

        const allowed = await prisma.adminPhone.findUnique({ where: { phone } });
        const isEnvAdmin = phone === process.env.ADMIN_PHONE?.replace(/\D/g, "").replace(/^972/, "0");
        if (!allowed && !isEnvAdmin) {
          return null;
        }

        // Spend a try before comparing, atomically — otherwise many guesses
        // sent at once would all be checked before any of them counted.
        const { count } = await prisma.adminOtp.updateMany({
          where: { phone, attempts: { lt: MAX_OTP_ATTEMPTS }, expiresAt: { gt: new Date() } },
          data: { attempts: { increment: 1 } },
        });
        if (count === 0) return null;
        const otp = await prisma.adminOtp.findUnique({ where: { phone } });
        if (!otp || otp.code !== code) return null;

        await prisma.adminOtp.delete({ where: { phone } });
        // The site's own number is always a full admin
        const role: AdminRole = !isEnvAdmin && allowed?.role === "analytics" ? "analytics" : "admin";
        return { id: phone, name: phone, role };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = (user as { role?: AdminRole }).role ?? "admin";
      return token;
    },
    session({ session, token }) {
      (session as { role?: AdminRole }).role = token.role === "analytics" ? "analytics" : "admin";
      return session;
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

/** Anyone signed in to the admin, analytics-only logins included. */
export async function adminSession() {
  return nextAuth.auth();
}

export async function adminRole(): Promise<AdminRole | null> {
  const session = await nextAuth.auth();
  if (!session) return null;
  return (session as { role?: AdminRole }).role === "analytics" ? "analytics" : "admin";
}

/**
 * A full admin's session, or null — an analytics-only login gets null here,
 * so every route guarded by `if (!(await auth()))` stays closed to it without
 * each one having to know about roles.
 */
export async function auth() {
  const session = await nextAuth.auth();
  if (!session || (session as { role?: AdminRole }).role === "analytics") return null;
  return session;
}
