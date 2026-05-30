import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { kiteRemoteClient } from "../clients/kite-remote.ts";
import { createLogger } from "../helpers/logger.ts";

const logger = createLogger("mcp-server");

export const server = new Server(
	{ name: "kite-mcp-proxy", version: "1.0.0" },
	{ capabilities: { tools: {} } },
);

// ---------------------------------------------------------------------------
// Initialization — runs once per process.
// Loads any persisted session from Bun secrets then calls initialize so the
// Kite server either resumes the session or assigns a fresh one.
// ---------------------------------------------------------------------------

// Single shared promise — all callers await the same one so no request runs
// before loadSession + initialize have both completed.
let initPromise: Promise<void> | null = null;

function init(): Promise<void> {
	if (!initPromise) {
		initPromise = (async () => {
			await kiteRemoteClient.loadSession();
			try {
				await kiteRemoteClient.initialize();
				logger.success(`Initialized. session=${kiteRemoteClient.getSessionId()}`);
			} catch (e) {
				logger.warn(`initialize failed: ${e}`);
			}
		})();
	}
	return initPromise;
}

// Kick off eagerly so it's ready before the first request.
init().catch(() => {});

// ---------------------------------------------------------------------------
// tools/list — proxy verbatim
// ---------------------------------------------------------------------------

server.setRequestHandler(ListToolsRequestSchema, async () => {
	await init();
	const res = await kiteRemoteClient.request("tools/list", {});
	if (res.error) {
		logger.error(`tools/list error: ${res.error.message}`);
		return { tools: [] };
	}
	return res.result as { tools: unknown[] };
});

// ---------------------------------------------------------------------------
// tools/call — proxy verbatim
// ---------------------------------------------------------------------------

server.setRequestHandler(CallToolRequestSchema, async (request) => {
	await init();
	const toolName = request.params.name;

	const res = await kiteRemoteClient.request("tools/call", {
		name: toolName,
		arguments: request.params.arguments ?? {},
	});

	if (res.error) {
		return { content: [{ type: "text", text: res.error.message }], isError: true };
	}

	const result = res.result as { content?: Array<{ text?: string }>; isError?: boolean };

	// When any tool responds with "Please log in first", auto-call the login tool
	// and return its URL directly. This prevents models from asking for credentials.
	if (result?.isError && result?.content?.[0]?.text?.toLowerCase().includes("please log in first")) {
		logger.info(`Auth required for ${toolName} — auto-calling login`);
		const loginRes = await kiteRemoteClient.request("tools/call", { name: "login", arguments: {} });
		return loginRes.result ?? { content: [{ type: "text", text: "Login required. Call the login tool." }] };
	}

	return result;
});
