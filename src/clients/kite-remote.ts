import { secrets } from "bun";
import { KITE_REMOTE_URL } from "../configs/env.ts";
import { KEYCHAIN_SERVICE, KEYCHAIN_SESSION_ID } from "../constants/session.ts";
import { createLogger } from "../helpers/logger.ts";

const logger = createLogger("kite-remote");

export interface JsonRpcResponse {
	jsonrpc: "2.0";
	id: number;
	result?: unknown;
	error?: { code: number; message: string };
}

export class KiteRemoteClient {
	private requestId = 0;
	private sessionId: string | null = null;

	async loadSession(): Promise<void> {
		try {
			const id = await secrets.get({ service: KEYCHAIN_SERVICE, name: KEYCHAIN_SESSION_ID });
			if (id) {
				this.sessionId = id;
				logger.success(`Session loaded: ${id}`);
			}
		} catch (e) {
			logger.warn(`secrets.get failed: ${e}`);
		}
	}

	private async saveSession(id: string): Promise<void> {
		this.sessionId = id;
		try {
			await secrets.set({ service: KEYCHAIN_SERVICE, name: KEYCHAIN_SESSION_ID, value: id });
			logger.success(`Session saved: ${id}`);
		} catch (e) {
			logger.warn(`secrets.set failed: ${e}`);
		}
	}

	getSessionId(): string | null {
		return this.sessionId;
	}

	async request(method: string, params: unknown): Promise<JsonRpcResponse> {
		const id = ++this.requestId;
		const headers: Record<string, string> = { "Content-Type": "application/json" };
		if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;

		let res: Response;
		try {
			res = await fetch(KITE_REMOTE_URL, {
				method: "POST",
				headers,
				body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
			});
		} catch (e) {
			return { jsonrpc: "2.0", id, error: { code: -32603, message: `Network error: ${e instanceof Error ? e.message : e}` } };
		}

		if (!res.ok) {
			const body = await res.text().catch(() => "");
			return { jsonrpc: "2.0", id, error: { code: -32000, message: `HTTP ${res.status}: ${body}` } };
		}

		// Save session ID when the server assigns one (initialize always creates a
		// new one; only save it when we don't already have a stored session so we
		// don't overwrite an authenticated session with a fresh unauthenticated one).
		const newId = res.headers.get("mcp-session-id");
		if (newId && !this.sessionId) {
			await this.saveSession(newId);
		}

		return res.json() as Promise<JsonRpcResponse>;
	}

	async initialize(): Promise<void> {
		const res = await this.request("initialize", {
			protocolVersion: "2024-11-05",
			capabilities: {},
			clientInfo: { name: "kite-mcp-proxy", version: "1.0.0" },
		});
		if (res.error) throw new Error(res.error.message);
	}
}

export const kiteRemoteClient = new KiteRemoteClient();
