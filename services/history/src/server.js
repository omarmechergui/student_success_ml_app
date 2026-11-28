import { createHistoryApp } from "./app.js";
import { loadHistoryConfig } from "./config.js";
import { HistoryDatabaseManager } from "./db.js";

const config = loadHistoryConfig();
const dbManager = new HistoryDatabaseManager(config);
const dbConnected = await dbManager.connect();
const dbStatus = await dbManager.getStatus();

if (config.nodeEnv === "production" && !dbConnected) {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      service: "prediction-history-service",
      message: "Startup aborted: History Service could not connect to MongoDB in production mode.",
      db_status: dbStatus.status,
    })
  );
  process.exit(1);
}

const app = createHistoryApp(config, dbManager);
const server = app.listen(config.port, config.host, (err) => {
  if (err) {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "error",
        service: "prediction-history-service",
        message: `Prediction History Service failed to listen on http://${config.host}:${config.port}: ${err.message}`,
        code: err.code || null,
      })
    );
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      service: "prediction-history-service",
      message: `Prediction History Service listening on http://${config.host}:${config.port}`,
      db_status: dbStatus.status,
      node_env: config.nodeEnv,
    })
  );
});

const shutdown = async (signal) => {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), level: "info", service: "prediction-history-service", message: `Received ${signal}, shutting down.` }));
  const timer = setTimeout(() => process.exit(1), 5000).unref();
  await new Promise((resolve) => server.close(resolve));
  await dbManager.close();
  clearTimeout(timer);
  process.exit(0);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
