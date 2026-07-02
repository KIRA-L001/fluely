import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

// The app previously had no Vite config, which meant `base` defaulted to "/".
// That breaks the packaged build because index.html is loaded via file:// and
// absolute asset paths (/assets/...) fail to resolve. Setting base to "./"
// produces relative asset URLs that work in both dev and the Electron file://
// production load.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Larger chunks are fine for a desktop app; silence the noisy warning.
    chunkSizeWarningLimit: 2000
  }
})
