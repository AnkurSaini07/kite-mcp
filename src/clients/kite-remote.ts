import { secrets } from "bun";
import { KITE_REMOTE_URL } from "../configs/env.ts";
import {
	KEYCHAIN_CREATED_AT,
	KEYCHAIN_SERVICE,
	KEYCHAIN_SESSION_ID,
	SESSION_LIFETIME_MS,
} from "../constants/session.ts";
import { createLogger } from "../helpers/logger.ts";

const logger = createLogger("kite-remote-client");

export interface JsonRpcRequest {
	jsonrpc: "2.0";
	id: number;
	method: string;
	params: unknown;
}

export interface JsonRpcResponse {
	jsonrpc: "2.0";
	id: number;
	result?: unknown;
	error?: {
		code: number;
		message: string;
		data?: unknown;
	};
}

export class KiteRemoteClient {
	private requestId = 0;
	private cachedSessionId: string | null = null;

	/**
	 * Retrieve the current active session ID, or return null if not found or expired.
	 */
	public async getActiveSessionId(): Promise<string | null> {
		if (this.cachedSessionId) {
			const isExpired = await this.checkSessionExpired();
			if (!isExpired) {
				return this.cachedSessionId;
			}
		}

		// Retrieve from Bun secrets (macOS Keychain)
		const sessionId = await secrets.get({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_SESSION_ID,
		});

		const createdAtStr = await secrets.get({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_CREATED_AT,
		});

		const now = Date.now();

		if (sessionId && createdAtStr) {
			const createdAt = Number.parseInt(createdAtStr, 10);
			if (now - createdAt < SESSION_LIFETIME_MS) {
				logger.info(
					`Reusing existing valid session ID (created at ${new Date(createdAt).toISOString()})`,
				);
				this.cachedSessionId = sessionId;
				return sessionId;
			}
			logger.info("Saved session ID has expired.");
			await this.clearSession();
		}

		return null;
	}

	/**
	 * Save the session ID in Bun secrets with current timestamp.
	 */
	public async saveSessionId(sessionId: string): Promise<void> {
		const now = Date.now();
		await secrets.set({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_SESSION_ID,
			value: sessionId,
		});

		await secrets.set({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_CREATED_AT,
			value: now.toString(),
		});

		logger.success(`Persisted session ID returned by server: ${sessionId}`);
		this.cachedSessionId = sessionId;
	}

	/**
	 * Force clear the active session due to expiry or authorization failure.
	 */
	public async clearSession(): Promise<void> {
		logger.warn("Clearing active session from Bun secrets...");
		this.cachedSessionId = null;

		await secrets.delete({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_SESSION_ID,
		});

		await secrets.delete({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_CREATED_AT,
		});

		logger.info("Session successfully cleared.");
	}

	/**
	 * Helper to check if the session is expired.
	 */
	private async checkSessionExpired(): Promise<boolean> {
		const createdAtStr = await secrets.get({
			service: KEYCHAIN_SERVICE,
			name: KEYCHAIN_CREATED_AT,
		});

		if (!createdAtStr) return true;

		const createdAt = Number.parseInt(createdAtStr, 10);
		return Date.now() - createdAt >= SESSION_LIFETIME_MS;
	}

	/**
	 * Send an authenticated JSON-RPC request to the remote server.
	 */
	public async sendJsonRpc(
		method: string,
		params: unknown,
	): Promise<JsonRpcResponse> {
		const sessionId = await this.getActiveSessionId();
		const currentId = ++this.requestId;

		logger.debug(`Sending JSON-RPC request: method=${method}, id=${currentId}`);

		try {
			const headers: Record<string, string> = {
				"Content-Type": "application/json",
			};
			if (sessionId) {
				headers["Mcp-Session-Id"] = sessionId;
			}

			const response = await fetch(KITE_REMOTE_URL, {
				method: "POST",
				headers,
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: currentId,
					method,
					params,
				} as JsonRpcRequest),
			});

			if (!response.ok) {
				const errorText = await response.text();
				logger.error(
					`Remote HTTP server returned status ${response.status} ${response.statusText}: ${errorText}`,
				);
				return {
					jsonrpc: "2.0",
					id: currentId,
					error: {
						code: -32000,
						message: `HTTP error from remote server: ${response.status} ${response.statusText} - ${errorText}`,
					},
				};
			}

			// Capture the session ID if returned in response headers
			const responseSessionId = response.headers.get("mcp-session-id");
			if (responseSessionId && responseSessionId !== sessionId) {
				await this.saveSessionId(responseSessionId);
			}

			const payload = (await response.json()) as JsonRpcResponse;

			// Intercept errors and check if it represents a session authorization error
			if (payload.error) {
				const errMsg = payload.error.message.toLowerCase();
				if (
					errMsg.includes("session not found") ||
					errMsg.includes("unauthorized") ||
					errMsg.includes("session error") ||
					errMsg.includes("invalid session")
				) {
					logger.warn(
						`Remote server reported session authentication failure: ${payload.error.message}`,
					);
					await this.clearSession();
				}
			}

			return payload;
		} catch (error) {
			logger.error(
				`Network communication exception during method ${method}:`,
				error,
			);
			return {
				jsonrpc: "2.0",
				id: currentId,
				error: {
					code: -32603,
					message: `Proxy connection exception: ${error instanceof Error ? error.message : String(error)}`,
				},
			};
		}
	}

	/**
	 * Query the remote server for capabilities/initialization.
	 */
	public async initialize(): Promise<unknown> {
		logger.info("Initializing remote hosted server session...");
		const response = await this.sendJsonRpc("initialize", {
			protocolVersion: "2024-11-05",
			capabilities: {},
			clientInfo: {
				name: "kite-mcp-proxy",
				version: "1.0.0",
			},
		});

		if (response.error) {
			throw new Error(
				`Failed to initialize remote server: ${response.error.message}`,
			);
		}

		logger.success("Remote server session successfully initialized.");
		return response.result;
	}

	/**
	 * Retrieve the list of tools from the remote server.
	 */
	public async fetchRemoteTools(): Promise<unknown> {
		logger.info("Fetching remote tools list...");
		const response = await this.sendJsonRpc("tools/list", {});

		if (response.error) {
			throw new Error(
				`Failed to fetch tools list from remote server: ${response.error.message}`,
			);
		}

		logger.success("Remote tools list successfully fetched.");
		return response.result;
	}
}

export const kiteRemoteClient = new KiteRemoteClient();
