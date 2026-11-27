import { createHistoryApp } from "./app.js";
import { loadHistoryConfig } from "./config.js";
import { HistoryDatabaseManager } from "./db.js";

const config = loadHistoryConfig();
const dbManager = new HistoryDatabaseManager(config);
await dbManager.connect();

const app = createHistoryApp(config, dbManager);
const server = app.listen(config.port, config.host, () => {
  console.log(
    `Prediction History Service listening on http://${config.host}:${config.port} (DB: ${
      dbManager.connected ? "connected" : dbManager._status
    })`
  );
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
