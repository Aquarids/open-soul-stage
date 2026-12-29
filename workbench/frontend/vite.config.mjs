import { defineConfig, loadEnv } from "vite";
import { workbenchApi } from "../backend/api.mjs";
import vue from "@vitejs/plugin-vue";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "SOULSTAGE_");
  function attach(server) {
    server.middlewares.use(workbenchApi("../dev.sqlite", env));
  }
  return {
    plugins: [
      vue(),
      {
        name: "interview",
        configureServer: attach,
        configurePreviewServer: attach,
      },
    ],
    server: { host: "127.0.0.1", port: 3323, strictPort: true, cors: false },
    preview: { host: "127.0.0.1", cors: false },
  };
});
