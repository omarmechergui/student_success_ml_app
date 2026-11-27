import { createGatewayApp } from "./app.js";
import { loadGatewayConfig } from "./config.js";

const config = loadGatewayConfig();
const app = createGatewayApp(config);

const server = app.listen(config.port, config.host, () => {
  console.log(`API Gateway listening on http://${config.host}:${config.port}`);
});

process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});
process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
