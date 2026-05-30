import { LOG_FILE_PATH } from "../constants/session.ts";

export type LogLevel =
	| "DEBUG"
	| "INFO"
	| "SUCCESS"
	| "WARN"
	| "ERROR"
	| "FATAL";

export class Logger {
	private tag: string;

	constructor(tag: string) {
		this.tag = tag;
	}

	private log(level: LogLevel, message: string, error?: unknown) {
		const timestamp = new Date().toISOString();
		const errorDetails = error
			? `\n[Error Details] ${error instanceof Error ? error.stack || error.message : String(error)}`
			: "";
		const logLine = `[${timestamp}] [${level}] [${this.tag}] ${message}${errorDetails}`;

		// 1. Natively write safely to stderr so it displays in terminal/logs without polluting stdout (standard JSON-RPC channel)
		process.stderr.write(`${logLine}\n`);

		// 2. Append to log file using Bun's native write API
		const options = { append: true } as unknown as {
			mode?: number;
			createPath?: boolean;
		};
		Bun.write(LOG_FILE_PATH, `${logLine}\n`, options).catch((err) => {
			process.stderr.write(
				`[Logger Error] Failed to write to log file: ${err.message}\n`,
			);
		});
	}

	public debug(message: string) {
		this.log("DEBUG", message);
	}

	public info(message: string) {
		this.log("INFO", message);
	}

	public success(message: string) {
		this.log("SUCCESS", message);
	}

	public warn(message: string) {
		this.log("WARN", message);
	}

	public error(message: string, error?: unknown) {
		this.log("ERROR", message, error);
	}

	public fatal(message: string, error?: unknown) {
		this.log("FATAL", message, error);
	}
}

export function createLogger(tag: string): Logger {
	return new Logger(tag);
}
