// eslint.config.mjs
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	// Build output, Node build scripts, tests (run by Node, not Obsidian) and release packages.
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "version-bump.mjs", "release.mjs", "tests", "Release", "assets"]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.*"],
				},
			},
		},
	},
]);
