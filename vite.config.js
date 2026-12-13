import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Dev only: serve /api/*.js (Vercel functions) from the Vite dev server so the whole app runs locally.
const devApi = () => ({
  name: 'dev-api',
  configureServer(server) {
    Object.assign(process.env, loadEnv('development', process.cwd(), ''))
    server.middlewares.use(async (req, res, next) => {
      const m = req.url.match(/^\/api\/([\w-]+)/)
      if (!m) return next()
      try {
        const mod = await server.ssrLoadModule(`/api/${m[1]}.js`)
        const handler = mod[req.method]
        if (!handler) { res.statusCode = 405; return res.end() }
        const chunks = []
        for await (const c of req) chunks.push(c)
        const request = new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined })
        const response = await handler(request)
        res.statusCode = response.status
        response.headers.forEach((v, k) => res.setHeader(k, v))
        res.end(Buffer.from(await response.arrayBuffer()))
      } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ message: e.message })) }
    })
  },
})

export default defineConfig({
  plugins: [react(), devApi()],
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  build: { chunkSizeWarningLimit: 4000 },
})
