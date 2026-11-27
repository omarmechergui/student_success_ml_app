import { createAuthApp } from "./app.js";
import { loadAuthConfig } from "./config.js";
import { AuthDatabaseManager } from "./db.js";

const config = loadAuthConfig();
const dbManager = new AuthDatabaseManager(config);
await dbManager.connect();

const app = createAuthApp(config, dbManager);
const server = app.listen(config.port, config.host, () => {
  console.log(`Auth Service listening on http://${config.host}:${config.port} (DB: ${dbManager.getStatus().status})`);
});

process.on("SIGINT", async () => {
  server.close();
  await dbManager.close();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  server.close();
  await dbManager.close();
  process.exit(0);
});
