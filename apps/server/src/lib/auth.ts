import process from "node:process";
import { expo } from "@better-auth/expo";
import { APP_REVIEW_EMAIL } from "@cmumaps/common";
import { db } from "@cmumaps/db/client";
import { account, session, user, verification } from "@cmumaps/db/schema";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth, keycloak } from "better-auth/plugins";
import { and, eq } from "drizzle-orm";
import { env } from "../env.ts";

const isProd = process.env.NODE_ENV === "production";
export const passwordSignInEnabled = Boolean(env.PASSWORD_SIGN_IN);
console.log(`NODE_ENV=${process.env.NODE_ENV ?? "<unset>"} isProd=${isProd}`);

// https://www.better-auth.com/docs/installation#create-a-better-auth-instance
// https://www.better-auth.com/docs/plugins/generic-oauth#pre-configured-provider-helpers
export const auth = betterAuth({
  baseURL: env.SERVER_URL,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification },
  }),
  account: { encryptOAuthTokens: true },
  trustedOrigins: [
    env.SERVER_URL,
    "cmumaps://",
    "cmumaps://*",
    // Expo Go: "exp://" matches any host/port (simulator, LAN, Metro tunnel).
    ...(isProd ? [] : ["exp://"]),
  ],
  advanced: {
    // Cloudflare Tunnel sets X-Forwarded-Proto / Host.
    trustedProxyHeaders: !isProd,
  },
  // App Store review path is enabled only when PASSWORD_SIGN_IN is set.
  emailAndPassword: {
    enabled: passwordSignInEnabled,
    disableSignUp: true,
  },
  plugins: [
    expo(),
    genericOAuth({
      config: [
        keycloak({
          clientId: env.AUTH_CLIENT_ID,
          clientSecret: env.AUTH_CLIENT_SECRET,
          issuer: env.AUTH_ISSUER,
          redirectURI: `${env.SERVER_URL}/api/auth/callback/keycloak`,
          scopes: ["openid", "email", "profile", "offline_access"],
        }),
      ],
    }),
  ],
});

/** Seed or update the App Store review credential. */
export const ensureAppReviewUser = async () => {
  const password = env.PASSWORD_SIGN_IN;
  if (!password) {
    return;
  }
  const ctx = await auth.$context;
  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(user)
      .values({
        id: crypto.randomUUID(),
        email: APP_REVIEW_EMAIL,
        name: "App Review",
        emailVerified: true,
      })
      .onConflictDoNothing({ target: user.email })
      .returning({ id: user.id });

    if (created) {
      await tx.insert(account).values({
        id: crypto.randomUUID(),
        userId: created.id,
        accountId: created.id,
        providerId: "credential",
        password: await ctx.password.hash(password),
      });
      return;
    }

    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, APP_REVIEW_EMAIL))
      .for("update");
    if (!existing) throw new Error("App Review user not found");

    const [credential] = await tx
      .select({ id: account.id, password: account.password })
      .from(account)
      .where(
        and(
          eq(account.userId, existing.id),
          eq(account.accountId, existing.id),
          eq(account.providerId, "credential"),
        ),
      );
    if (!credential) throw new Error("App Review email already belongs to a non-review account");
    if (
      !credential.password ||
      !(await ctx.password.verify({ hash: credential.password, password }))
    ) {
      await tx
        .update(account)
        .set({ password: await ctx.password.hash(password), updatedAt: new Date() })
        .where(eq(account.id, credential.id));
    }
  });
  console.log(`App Review user ready (${APP_REVIEW_EMAIL})`);
};
