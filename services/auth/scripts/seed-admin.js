/**
 * Protected CLI utility to bootstrap an initial Administrator account.
 * Never exposed via HTTP or public registration.
 *
 * Usage (from services/auth):
 *   $env:ADMIN_BOOTSTRAP_EMAIL="admin@school.edu"
 *   $env:ADMIN_BOOTSTRAP_PASSWORD="StrongAdminPass123!"
 *   $env:ADMIN_BOOTSTRAP_NAME="Platform Admin"
 *   pnpm run seed:admin
 */

import crypto from "node:crypto";
import { loadAuthConfig } from "../src/config.js";
import { AuthDatabaseManager } from "../src/db.js";
import { hashPassword, validatePasswordStrength } from "../src/password.js";

export async function seedAdminUser(dbManager, { email, password, displayName = "System Administrator" }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("A valid ADMIN_BOOTSTRAP_EMAIL is required.");
  }
  const pwErr = validatePasswordStrength(password);
  if (pwErr) {
    throw new Error(pwErr);
  }
  if (!dbManager.connected) {
    throw new Error("MongoDB must be connected before running admin bootstrap.");
  }

  const existing = await dbManager.users().findOne({ email: cleanEmail });
  if (existing) {
    if (existing.role === "admin") {
      return { created: false, promoted: false, user_id: existing.user_id, email: existing.email };
    }
    throw new Error("Account already exists with non-admin role; use Admin management to promote safely.");
  }

  const now = new Date();
  const doc = {
    user_id: `usr_${crypto.randomUUID().replaceAll("-", "")}`,
    email: cleanEmail,
    display_name: String(displayName || "System Administrator").trim().slice(0, 80),
    password_hash: await hashPassword(password),
    role: "admin",
    status: "active",
    token_version: 1,
    failed_login_attempts: 0,
    locked_until: null,
    created_at: now,
    updated_at: now,
    last_login_at: null,
  };
  await dbManager.users().insertOne(doc);
  return { created: true, user_id: doc.user_id, email: doc.email };
}

const isMain = process.argv[1] && process.argv[1].endsWith("seed-admin.js");
if (isMain) {
  const config = loadAuthConfig();
  const db = new AuthDatabaseManager(config);
  const ok = await db.connect();
  if (!ok) {
    console.error("Failed to connect to MongoDB. Configure MONGODB_URI in services/auth/.env first.");
    process.exit(1);
  }
  try {
    const res = await seedAdminUser(db, {
      email: process.env.ADMIN_BOOTSTRAP_EMAIL,
      password: process.env.ADMIN_BOOTSTRAP_PASSWORD,
      displayName: process.env.ADMIN_BOOTSTRAP_NAME || "System Administrator",
    });
    console.log(res.created ? `Created admin user ${res.email} (${res.user_id}).` : `Admin already exists: ${res.email}`);
  } catch (err) {
    console.error("Admin bootstrap failed:", err.message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
