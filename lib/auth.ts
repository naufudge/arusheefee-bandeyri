import NextAuth from "next-auth";
import type { JWT } from "next-auth/jwt";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { fetchUserProfile } from "@/lib/graph";
import { graphTokenNeedsRefresh, refreshGraphToken } from "@/lib/graph-token";
import { PERMISSIONS } from "@/lib/permissions";
import { resolveStaff } from "@/lib/staff-resolve";
import { prisma } from "@/lib/prisma";

const TENANT_ID = process.env.AUTH_MICROSOFT_TENANT_ID!;

// The session lives in a cookie sent with every request; past ~16 KB of
// headers the server answers 431 and the user can't use the site. So the
// unused profile photo goes, and the Graph tokens (several KB) stay only
// with those who can run tenant sync, their one use. Also slims cookies
// issued before this.
function slimToken(token: JWT): JWT {
  delete token.picture;
  if (!token.permissions?.includes(PERMISSIONS.STAFF_SYNC)) {
    delete token.accessToken;
    delete token.accessTokenExpiresAt;
    delete token.refreshToken;
  }
  return token;
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    MicrosoftEntraID({
      clientId: process.env.AUTH_MICROSOFT_CLIENT_ID!,
      clientSecret: process.env.AUTH_MICROSOFT_CLIENT_SECRET!,
      // Pinning the issuer to OUR tenant turns this into a single-tenant
      // login. Anyone signing in with a different tenant's account will
      // be rejected at the OIDC layer before our callbacks run.
      issuer: `https://login.microsoftonline.com/${TENANT_ID}/v2.0`,
      authorization: {
        params: {
          // openid/profile/email          → standard OIDC identity claims
          // User.Read                     → /me (per-login enrichment)
          // User.Read.All                 → /users (admin-consented; needed for tenant sync)
          // offline_access                → issues a refresh_token, used to renew
          //                                 the Graph token (lib/graph-token.ts)
          scope:
            "openid profile email User.Read User.Read.All offline_access",
        },
      },
      // The default also downloads the profile photo into the session
      // cookie; nothing shows it (see slimToken).
      profile: (profile) => ({
        id: profile.sub,
        name: profile.name,
        email: profile.email,
        image: null,
      }),
    }),
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },

  callbacks: {
    // Defence in depth: also enforce the tenant check in code, in case the
    // issuer config is ever loosened.
    async signIn({ profile }) {
      if (!profile) return false;
      if (profile.tid !== TENANT_ID) return false;
      const email = (profile.email ?? profile.preferred_username) as
        | string
        | undefined;
      if (!email) return false;
      return true;
    },

    // Runs on every JWT generation. On the actual sign-in event we use the
    // shared matching cascade to find or create the Staff row, enrich it
    // with jobTitle/department from Graph, then stash the ids/identity on
    // the token so subsequent requests don't need a DB hit.
    async jwt({ token, profile, account, trigger }) {
      if (trigger === "signIn" && profile) {
        const azureOid = profile.oid as string;
        const email = (profile.email ??
          profile.preferred_username) as string;
        const name = (profile.name as string) ?? email;
        const emailNorm = email.toLowerCase();

        // Persist Microsoft Graph access token onto the JWT so subsequent
        // server actions (e.g. tenant sync) can call Graph on the user's
        // behalf. It lasts about an hour; the refresh token renews it.
        // slimToken drops both for users who can't run tenant sync.
        if (account?.access_token) {
          token.accessToken = account.access_token;
        }
        if (typeof account?.expires_at === "number") {
          token.accessTokenExpiresAt = account.expires_at;
        }
        if (account?.refresh_token) {
          token.refreshToken = account.refresh_token;
        }

        // Best-effort Graph enrichment. fetchUserProfile returns null on
        // any failure (timeout, 4xx, 5xx); resolveStaff treats null as
        // "leave existing values alone".
        const graph = account?.access_token
          ? await fetchUserProfile(account.access_token)
          : null;

        const staff = await resolveStaff({
          azureOid,
          email: emailNorm,
          name,
          jobTitle: graph?.jobTitle ?? null,
          department: graph?.department ?? null,
          trigger: "login",
        });

        token.staffId = staff.id;
        token.email = staff.email ?? emailNorm;
        token.name = staff.name;

        // Compute the user's effective permissions = union of all
        // permissions across every Role assigned to this Staff. Cached on
        // the JWT until next sign-in. Role/permission changes take effect
        // when the user signs out and back in.
        const withRoles = await prisma.staff.findUnique({
          where: { id: staff.id },
          select: { roles: { select: { permissions: true } } },
        });
        const permissions = Array.from(
          new Set((withRoles?.roles ?? []).flatMap((r) => r.permissions)),
        );
        token.permissions = permissions;
        return slimToken(token);
      }
      // Later requests: renew the Graph token shortly before it expires.
      const slim = slimToken(token);
      if (graphTokenNeedsRefresh(slim)) return refreshGraphToken(slim);
      return slim;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.staffId as string;
        session.user.email = (token.email as string) ?? session.user.email;
        session.user.name = (token.name as string) ?? session.user.name;
      }
      // Permissions are safe to expose to the client (used by
      // useHasPermission hook for cosmetic UI gating). Server-side checks
      // remain authoritative.
      session.permissions = (token.permissions as string[] | undefined) ?? [];
      // Server-only: never let these reach the browser. The root layouts
      // strip `accessToken` (and `accessTokenExpiresAt`) before passing
      // the session to <SessionProvider>.
      session.accessToken = token.accessToken;
      session.accessTokenExpiresAt = token.accessTokenExpiresAt;
      return session;
    },
  },
});
