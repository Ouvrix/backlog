import { DEFAULT_BROWSER_HOSTNAME, isLoopbackBrowserHostname } from "./browser-host.ts";

/**
 * Ouvrix fork: a project's own files (config, task files) are data, not instructions for this machine.
 * Commands and network settings that come from a checkout run only when the person who runs Backlog
 * opts in for the whole session with this variable.
 */
export const TRUST_REPO_COMMANDS_ENV = "OUVRIX_BACKLOG_TRUST_REPO_COMMANDS";

export function trustRepoCommands(environment: Readonly<Record<string, string | undefined>> = process.env): boolean {
	return environment[TRUST_REPO_COMMANDS_ENV] === "1";
}

/** The status-change command from the project config, only when repo commands are trusted. */
export function trustedStatusCommand(
	value: string | undefined,
	environment: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
	return trustRepoCommands(environment) ? value : undefined;
}

/** The editor from the project config, only when repo commands are trusted. */
export function trustedConfigEditor(
	value: string | undefined,
	environment: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
	return trustRepoCommands(environment) ? value : undefined;
}

/**
 * The listening host from the project config. A checkout cannot open the board to the network:
 * a non-loopback host from config is ignored (loopback is used) unless repo commands are trusted.
 * The `--host` flag is the person's own choice and does not pass through here.
 */
export function trustedConfigHostname(
	value: string | undefined,
	environment: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
	if (value === undefined || trustRepoCommands(environment) || isLoopbackBrowserHostname(value)) return value;
	console.warn(
		`Ignoring browserHostname "${value}" from the project config: a checkout cannot open the board to the network. Listening on ${DEFAULT_BROWSER_HOSTNAME}. Pass --host to choose it yourself.`,
	);
	return undefined;
}
