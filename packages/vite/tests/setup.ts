import { cpSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { normalizePath } from "vite";
import { onTestFinished, vi } from "vitest";

import type { Mount } from "../src/nodecg.ts";

export const copyFixture = (name: string) => {
	const tempDir = mkdtempSync(path.join(tmpdir(), "nodecg-vite-"));
	onTestFinished(() => {
		rmSync(tempDir, { recursive: true, force: true });
	});
	const project = normalizePath(realpathSync.native(tempDir));
	cpSync(path.join(import.meta.dirname, "fixtures", name), project, {
		recursive: true,
	});
	return project;
};

export const stubMount = () =>
	vi.fn<Mount>().mockReturnValue('document.title = "mounted";\n');
