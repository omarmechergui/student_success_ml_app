/**
 * Safe one-time migration helper tagging existing pre-auth prediction_history
 * documents without user_id as `legacy_unassigned`. Never assigns them to users.
 *
 * Usage:
 *   pnpm run migrate:legacy
 */

import { loadHistoryConfig } from "../src/config.js";
import { backfillLegacyPredictions, HistoryDatabaseManager } from "../src/db.js";

const config = loadHistoryConfig();
const db = new HistoryDatabaseManager(config);
const ok = await db.connect();
if (!ok) {
  console.error("Failed to connect to MongoDB. Configure MONGODB_URI in services/history/.env first.");
  process.exit(1);
}

try {
  const res = await backfillLegacyPredictions(db);
  console.log(`Tagged ${res.modifiedCount} pre-auth prediction record(s) as legacy_unassigned.`);
} finally {
  await db.close();
}
