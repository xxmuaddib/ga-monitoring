import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

// In the container the built assets are served by nginx, which proxies /api to
// the api service (see nginx.conf). These proxies are only for running on the
// host — `npm run dev` and `npm run preview` — where the api is reachable on
// whatever port it was started with. `server` and `preview` need it declared
// separately; they do not share the setting.
const proxy = {
  "/api": {
    target: process.env.VITE_API_TARGET ?? "http://localhost:4000",
    changeOrigin: true,
  },
}

export default defineConfig({
  plugins: [react()],
  server: { host: true, proxy },
  preview: { proxy },
})
