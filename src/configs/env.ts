/**
 * Environment configuration manager.
 * Natively parses environment variables loaded automatically by Bun from `.env` or system variables.
 */

// Hosted remote Kite MCP Server endpoint
export const KITE_REMOTE_URL =
	process.env.KITE_REMOTE_URL || "https://mcp.kite.trade/mcp";

// Optional configuration parameters
export const LOG_LEVEL = process.env.LOG_LEVEL || "INFO";
