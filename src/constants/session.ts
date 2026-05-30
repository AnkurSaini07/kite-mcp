/**
 * Global session configuration constants for Kite MCP Proxy.
 */

// Keychain service and key identifiers
export const KEYCHAIN_SERVICE = "kite-mcp";
export const KEYCHAIN_SESSION_ID = "session-id";
export const KEYCHAIN_CREATED_AT = "session-created-at";

// Session validation prefix and constraints
export const SESSION_PREFIX = "kitemcp-";
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000; // 12 hours in milliseconds

// Log configuration constants
export const LOG_FILE_PATH = "kite-mcp.log";
