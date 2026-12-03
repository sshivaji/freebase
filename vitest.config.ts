import { defineConfig, mergeConfig } from "vitest/config";
import app from "./vite.config";
export default mergeConfig(app, defineConfig({ test: { include: ["src/**/*.test.ts"], css: { include: [/chessground\.cburnett\.css/] } } }));
