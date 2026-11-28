import { createGatewayApp } from "./app.js";
import { loadGatewayConfig } from "./config.js";

const config = loadGatewayConfig();
const app = createGatewayApp(config);

const server = app.listen(config.port, config.host, (err) => {
  if (err) {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "error",
        service: "api-gateway",
        message: `API Gateway failed to listen on http://${config.host}:${config.port}: ${err.message}`,
        code: err.code || null,
      })
    );
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      service: "api-gateway",
      message: `API Gateway listening on http://${config.host}:${config.port}`,
      node_env: config.nodeEnv,
    })
  );
});

const shutdown = (signal) => {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), level: "info", service: "api-gateway", message: `Received ${signal}, shutting down.` }));
  const timer = setTimeout(() => process.exit(1), 5000).unref();
  server.close(() => {
    clearTimeout(timer);
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
