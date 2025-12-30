import react from "@vitejs/plugin-react";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function copyExtensionFiles() {
  return {
    name: "copy-extension-files",
    apply: "build",
    async closeBundle() {
      const outDir = path.resolve(__dirname, "dist");
      await fs.mkdir(outDir, { recursive: true });

      const manifestSrc = path.resolve(__dirname, "manifest.json");
      const manifestDest = path.resolve(outDir, "manifest.json");
      await fs.copyFile(manifestSrc, manifestDest);
    }
  };
}

export default defineConfig({
  root: "src",
  publicDir: path.resolve(__dirname, "public"),
  plugins: [react(), copyExtensionFiles()],
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: path.resolve(__dirname, "src/popup/index.html"),
        viewer: path.resolve(__dirname, "src/viewer/index.html"),
        background: path.resolve(__dirname, "src/background.ts")
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === "background") return "background.js";
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/chunks/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]"
      }
    }
  }
});
