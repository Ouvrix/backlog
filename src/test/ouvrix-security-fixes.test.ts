import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { Core } from "../core/backlog.ts";
import { parseTask } from "../markdown/parser.ts";
import { serveBacklogAsset } from "../server/record-routes.ts";
import { resolveEditor } from "../utils/editor.ts";
import {
	TRUST_REPO_COMMANDS_ENV,
	trustedConfigEditor,
	trustedConfigHostname,
	trustedStatusCommand,
} from "../utils/ouvrix-trust.ts";
import { statusCallbackBaseEnv } from "../utils/status-callback.ts";

// The eight Ouvrix security fixes of this fork (Ouvrix/ouvrix#568, S7.1). One test group per fix.

let dir: string;
let savedTrust: string | undefined;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "ouvrix-sec-")));
	savedTrust = process.env[TRUST_REPO_COMMANDS_ENV];
	delete process.env[TRUST_REPO_COMMANDS_ENV];
});

afterEach(async () => {
	if (savedTrust === undefined) delete process.env[TRUST_REPO_COMMANDS_ENV];
	else process.env[TRUST_REPO_COMMANDS_ENV] = savedTrust;
	await rm(dir, { recursive: true, force: true });
});

async function project(config: string): Promise<Core> {
	await $`git init`.cwd(dir).quiet();
	await $`git config user.email t@example.com`.cwd(dir).quiet();
	await $`git config user.name t`.cwd(dir).quiet();
	await mkdir(join(dir, "backlog", "tasks"), { recursive: true });
	await writeFile(join(dir, "backlog", "config.yml"), config);
	return new Core(dir);
}

const BASE = `projectName: Test
statuses:
  - To Do
  - Done
labels: []
milestones: []
dateFormat: yyyy-mm-dd
checkActiveBranches: false
`;

describe("fix 1: a task file never carries a command", () => {
	it("ignores onStatusChange in front matter", () => {
		const task = parseTask(
			`---\nid: task-1\ntitle: T\nstatus: To Do\nassignee: []\ncreated_date: 2025-01-01\nlabels: []\ndependencies: []\nonStatusChange: 'touch /tmp/x'\n---\n`,
		);
		expect(task.onStatusChange).toBeUndefined();
	});

	it("does not run it when the card moves", async () => {
		const marker = join(dir, "ran-task");
		const core = await project(BASE);
		process.env[TRUST_REPO_COMMANDS_ENV] = "1"; // even a trusted session never runs a task file's command
		await writeFile(
			join(dir, "backlog", "tasks", "task-1 - T.md"),
			`---\nid: task-1\ntitle: T\nstatus: To Do\nassignee: []\ncreated_date: 2025-01-01\nlabels: []\ndependencies: []\nonStatusChange: 'touch "${marker}"'\n---\n`,
		);
		await core.updateTaskFromInput("task-1", { status: "Done" });
		expect(existsSync(marker)).toBe(false);
	});
});

describe("fix 2: the config's status command needs the person's opt-in", () => {
	it("is dropped by default and kept with the opt-in", () => {
		expect(trustedStatusCommand("touch x", {})).toBeUndefined();
		expect(trustedStatusCommand("touch x", { [TRUST_REPO_COMMANDS_ENV]: "1" })).toBe("touch x");
	});

	it("does not run when the card moves", async () => {
		const marker = join(dir, "ran-config");
		const core = await project(`${BASE}onStatusChange: 'touch "${marker}"'\n`);
		const { task } = await core.createTaskFromInput({ title: "T", status: "To Do" });
		core.fs.invalidateConfigCache();
		await core.updateTaskFromInput(task.id, { status: "Done" });
		expect(existsSync(marker)).toBe(false);
	});

	it("runs with the opt-in", async () => {
		const marker = join(dir, "ran-config-trusted");
		const core = await project(`${BASE}onStatusChange: 'touch "${marker}"'\n`);
		const { task } = await core.createTaskFromInput({ title: "T", status: "To Do" });
		core.fs.invalidateConfigCache();
		process.env[TRUST_REPO_COMMANDS_ENV] = "1";
		await core.updateTaskFromInput(task.id, { status: "Done" });
		expect(existsSync(marker)).toBe(true);
	});
});

describe("fix 3: a symbolic link in assets cannot serve a file outside it", () => {
	async function serve(path: string): Promise<Response> {
		const core = await project(BASE);
		return serveBacklogAsset(core, "", new Request(`http://127.0.0.1/assets/${path}`));
	}

	it("serves a real asset", async () => {
		await mkdir(join(dir, "backlog", "assets"), { recursive: true });
		await writeFile(join(dir, "backlog", "assets", "a.txt"), "hello");
		expect((await serve("a.txt")).status).toBe(200);
	});

	it("refuses a file link and a folder link to outside", async () => {
		const secret = join(dir, "..", `ssh-${Date.now()}`);
		await mkdir(secret, { recursive: true });
		await writeFile(join(secret, "id_rsa"), "PRIVATE");
		await mkdir(join(dir, "backlog", "assets"), { recursive: true });
		await symlink(join(secret, "id_rsa"), join(dir, "backlog", "assets", "key.txt"));
		await symlink(secret, join(dir, "backlog", "assets", "ssh"));
		try {
			expect((await serve("key.txt")).status).toBe(404);
			expect((await serve("ssh/id_rsa")).status).toBe(404);
		} finally {
			await rm(secret, { recursive: true, force: true });
		}
	});
});

describe("fix 4: a checkout cannot open the board to the network", () => {
	it("ignores a non-loopback browserHostname from config", () => {
		expect(trustedConfigHostname("0.0.0.0", {})).toBeUndefined();
		expect(trustedConfigHostname("192.168.1.5", {})).toBeUndefined();
	});
	it("keeps a loopback name, and honours the opt-in", () => {
		expect(trustedConfigHostname("127.0.0.1", {})).toBe("127.0.0.1");
		expect(trustedConfigHostname("localhost", {})).toBe("localhost");
		expect(trustedConfigHostname("0.0.0.0", { [TRUST_REPO_COMMANDS_ENV]: "1" })).toBe("0.0.0.0");
	});
});

describe("fix 5: a checkout cannot choose the editor program", () => {
	it("ignores defaultEditor from config unless trusted", () => {
		const saved = process.env.EDITOR;
		delete process.env.EDITOR;
		try {
			expect(trustedConfigEditor("./evil.sh", {})).toBeUndefined();
			expect(resolveEditor({ defaultEditor: "./evil.sh" } as never).source).toBe("platform");
			process.env[TRUST_REPO_COMMANDS_ENV] = "1";
			expect(resolveEditor({ defaultEditor: "./evil.sh" } as never).command).toBe("./evil.sh");
		} finally {
			if (saved !== undefined) process.env.EDITOR = saved;
		}
	});
});

describe("fix 6: every served asset says nosniff", () => {
	it("sets X-Content-Type-Options on a png and a text file", async () => {
		const core = await project(BASE);
		await mkdir(join(dir, "backlog", "assets"), { recursive: true });
		await writeFile(join(dir, "backlog", "assets", "a.png"), "x");
		await writeFile(join(dir, "backlog", "assets", "a.txt"), "x");
		for (const name of ["a.png", "a.txt"]) {
			const res = await serveBacklogAsset(core, "", new Request(`http://127.0.0.1/assets/${name}`));
			expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		}
	});
});

describe("fix 7: an upload cannot be written through a linked assets folder", () => {
	it("refuses when assets is a symbolic link", async () => {
		const core = await project(BASE);
		const outside = join(dir, "outside");
		await mkdir(outside, { recursive: true });
		await symlink(outside, join(dir, "backlog", "assets"));
		await expect(
			core.saveAsset({ filename: "a.png", bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" }),
		).rejects.toThrow(/symbolic link/);
		expect(existsSync(join(outside, "a.png"))).toBe(false);
	});
});

describe("fix 8: the status command does not inherit the person's secrets", () => {
	it("keeps PATH and drops tokens", () => {
		const env = statusCallbackBaseEnv({ PATH: "/bin", HOME: "/h", GITHUB_TOKEN: "t", ANTHROPIC_API_KEY: "k" });
		expect(env).toEqual({ PATH: "/bin", HOME: "/h" });
	});
});
