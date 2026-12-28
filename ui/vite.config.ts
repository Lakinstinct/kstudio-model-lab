import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-oxc";
import tailwindcss from "@tailwindcss/vite";

// Tauri expects a fixed port and no obfuscated asset names in dev.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 5183, strictPort: true },
  build: { target: "chrome110", outDir: "dist", emptyOutDir: true },
});
