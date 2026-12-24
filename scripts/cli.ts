import { eq } from "drizzle-orm";
import { db, getPool, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { createInvite, normalizeEmail } from "@/lib/invites";
import { runBankSync } from "@/lib/plaid/sync";

/**
 * Admin commands, run inside the app container:
 *   docker compose exec app node dist/cli.mjs create-invite you@example.com --role admin
 *   … list-users | set-role <email> <role> | disable <email> | enable <email>
 */

const ROLES = ["admin", "member", "viewer"] as const;
type Role = (typeof ROLES)[number];

function usage(): never {
  console.log(`usage:
  create-invite <email> [--role admin|member|viewer]   print a one-time sign-up link (7 days)
  list-users
  set-role <email> <admin|member|viewer>
  disable <email>      sign them out and block sign-in
  enable <email>
  bank-sync            fetch new charges from every connected bank now`);
  process.exit(2);
}

function role(v: string | undefined): Role {
  if (!v || !(ROLES as readonly string[]).includes(v)) {
    console.error(`role must be one of ${ROLES.join(", ")}`);
    process.exit(2);
  }
  return v as Role;
}

async function findUser(email: string | undefined) {
  if (!email) usage();
  const u = await db.query.user.findFirst({ where: eq(schema.user.email, normalizeEmail(email)) });
  if (!u) {
    console.error(`no user with email ${email}`);
    process.exit(1);
  }
  return u;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "create-invite": {
      const email = args[0];
      if (!email || !email.includes("@")) usage();
      const i = args.indexOf("--role");
      const r = role(i === -1 ? "member" : args[i + 1]);
      const { token, invite } = await createInvite({ email, role: r, createdById: null });
      console.log(`Invite for ${invite.email} (${r}), valid until ${invite.expiresAt.toISOString()}:`);
      console.log(`${env.appUrl.replace(/\/$/, "")}/invite/${token}`);
      break;
    }
    case "list-users": {
      const users = await db.select().from(schema.user).orderBy(schema.user.createdAt);
      if (!users.length) console.log("(no users yet: run create-invite <email> --role admin)");
      for (const u of users) console.log(`${u.email.padEnd(36)} ${u.role.padEnd(7)} ${u.disabled ? "DISABLED " : ""}${u.name}`);
      break;
    }
    case "set-role": {
      const u = await findUser(args[0]);
      const r = role(args[1]);
      await db.update(schema.user).set({ role: r, updatedAt: new Date() }).where(eq(schema.user.id, u.id));
      console.log(`${u.email} is now ${r}`);
      break;
    }
    case "disable":
    case "enable": {
      const u = await findUser(args[0]);
      const disabled = cmd === "disable";
      await db.update(schema.user).set({ disabled, updatedAt: new Date() }).where(eq(schema.user.id, u.id));
      if (disabled) await db.delete(schema.session).where(eq(schema.session.userId, u.id));
      console.log(`${u.email} ${disabled ? "disabled and signed out" : "enabled"}`);
      break;
    }
    case "bank-sync": {
      for (const c of await db.select().from(schema.bankConnections)) {
        const r = await runBankSync(c.id);
        console.log(`${c.bank}: ${r.kind}${r.kind === "retry" ? ` (${r.error})` : r.kind === "defer" ? ` (${r.reason})` : ""}`);
      }
      break;
    }
    default:
      usage();
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
