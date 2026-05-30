import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { kiteRemoteClient } from "../clients/kite-remote.ts";
import { createLogger } from "../helpers/logger.ts";

const logger = createLogger("mcp-proxy-server");

export const server = new Server(
	{
		name: "kite-mcp-proxy",
		version: "1.0.0",
	},
	{
		capabilities: {
			tools: {},
		},
	},
);

let isClientInitialized = false;

/**
 * Initialize remote client connection.
 */
async function ensureRemoteInitialized() {
	if (isClientInitialized) return;
	try {
		logger.info("Performing initial remote server handshake...");
		await kiteRemoteClient.initialize();
		isClientInitialized = true;
		logger.success("Initial remote server handshake successful.");
	} catch (error) {
		logger.error("Failed to perform initial remote handshake:", error);
		throw error;
	}
}

// --------------------------------------------------------------------------
// Request Handler: List Tools
// --------------------------------------------------------------------------
server.setRequestHandler(ListToolsRequestSchema, async () => {
	logger.info("Received tools/list request from AI client");
	try {
		await ensureRemoteInitialized();
		const result = await kiteRemoteClient.fetchRemoteTools();
		return result as {
			tools: Array<{
				name: string;
				description?: string;
				inputSchema: {
					type: "object";
					properties?: Record<string, unknown>;
					required?: string[];
				};
			}>;
		};
	} catch (error) {
		logger.error("Exception handling tools/list request:", error);
		return {
			tools: [],
		};
	}
});

// --------------------------------------------------------------------------
// Request Handler: Call Tool
// --------------------------------------------------------------------------
server.setRequestHandler(CallToolRequestSchema, async (request) => {
	const toolName = request.params.name;
	logger.info(`Received tools/call request from AI client: tool=${toolName}`);

	try {
		await ensureRemoteInitialized();

		const response = await kiteRemoteClient.sendJsonRpc("tools/call", {
			name: toolName,
			arguments: request.params.arguments,
		});

		if (response.error) {
			logger.error(
				`Remote tool call returned error: code=${response.error.code}, message=${response.error.message}`,
			);
			return {
				content: [
					{
						type: "text",
						text: `Proxy Tool Call Error: ${response.error.message} (Code: ${response.error.code})`,
					},
				],
				isError: true,
			};
		}

		logger.success(`Remote tool call completed successfully: tool=${toolName}`);
		return response.result as {
			content: Array<{
				type: "text";
				text: string;
			}>;
			isError?: boolean;
		};
	} catch (error) {
		logger.error(`Exception during tools/call for tool=${toolName}:`, error);
		return {
			content: [
				{
					type: "text",
					text: `Proxy Internal Exception: ${error instanceof Error ? error.message : String(error)}`,
				},
			],
			isError: true,
		};
	}
});
