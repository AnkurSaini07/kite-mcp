import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createLogger } from "./helpers/logger.ts";
import { server } from "./services/mcp-server.ts";

const logger = createLogger("bootstrap");

async function main() {
	logger.info(
		"Initializing Stdio transport and connecting to local MCP server...",
	);
	const transport = new StdioServerTransport();
	await server.connect(transport);
	logger.success("Kite MCP Proxy Server is listening on Stdio!");
}

// Graceful shutdown registration
function handleExit(signal: string) {
	logger.info(
		`Received signal ${signal}. Cleaning up resources and exiting...`,
	);
	process.exit(0);
}

process.on("SIGINT", () => handleExit("SIGINT"));
process.on("SIGTERM", () => handleExit("SIGTERM"));

main().catch((error) => {
	logger.fatal("Kite MCP Proxy Server crashed during startup:", error);
	process.exit(1);
});
