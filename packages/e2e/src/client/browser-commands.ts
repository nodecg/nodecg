declare module "vitest/internal/browser" {
	interface BrowserCommands {
		navigate: (url: string) => Promise<void>;
		restartServer: (suite: string) => Promise<void>;
		readSuiteFile: (suite: string, file: string) => Promise<string>;
		writeSuiteFile: (
			suite: string,
			file: string,
			content: string,
		) => Promise<void>;
		removeSuiteFile: (suite: string, file: string) => Promise<void>;
		watchHotReloadClient: () => Promise<void>;
		waitHotReloadClient: () => Promise<void>;
	}
}
