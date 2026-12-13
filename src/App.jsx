import { Suspense, lazy, useEffect } from 'react'
import { usePath, Link } from './router.jsx'
import { toolById, TOOLS } from './tools/registry.js'
import { observeReveals, scrollToTarget } from './smooth.js'
import Nav from './components/Nav.jsx'
import Home from './components/Home.jsx'
import Workspace from './components/Workspace.jsx'
import Badge from './components/Badge.jsx'
import { SendPage, ReceivePage } from './components/Transfer.jsx'
const AiChecker = lazy(() => import('./components/AiChecker.jsx'))

function ToolPage({ tool }) {
  const related = TOOLS.filter((t) => t.cat === tool.cat && t.id !== tool.id).slice(0, 4)
  return (
    <>
      <section className="tool-head">
        <Badge tool={tool} size={56} />
        <h1>{tool.name}</h1>
        <p>{tool.desc}</p>
      </section>
      <Workspace tool={tool} />
      {tool.note && <p className="tool-note">{tool.note}</p>}
      {related.length > 0 && (
        <div className="related">
          <span>Related:</span>
          {related.map((t) => <Link key={t.id} to={`/tool/${t.id}`}>{t.name}</Link>)}
        </div>
      )}
    </>
  )
}

export default function App() {
  const path = usePath()
  const id = path.match(/^\/tool\/([\w-]+)/)?.[1]
  const tool = id && toolById(id)
  const recvCode = path.match(/^\/r\/([\w-]+)/)?.[1]
  const page = path === '/ai-checker' ? <Suspense fallback={<p className="hint center">Loading…</p>}><AiChecker /></Suspense> : path === '/send' ? <SendPage /> : path === '/receive' || recvCode ? <ReceivePage key={recvCode || 'manual'} code={recvCode} /> : null

  useEffect(() => {
    document.title = tool ? `${tool.name} — File-Converter` : path === '/ai-checker' ? 'AI Detector & Humanizer — File-Converter' : page ? 'Send & receive — File-Converter' : 'File-Converter — Convert any file, free'
    scrollToTarget(0, true)
    requestAnimationFrame(observeReveals)
  }, [path])

  return (
    <div className="page">
      {page ? <div className="frame main"><Nav />{page}</div> : tool || id ? (
        <div className="frame main">
          <Nav />
          {tool ? <ToolPage tool={tool} /> : (
            <section className="tool-head"><h1>Tool not found</h1><p><Link to="/">Back to all tools</Link></p></section>
          )}
        </div>
      ) : <Home nav={<Nav />} />}
      <footer className="foot">
        <span>© {new Date().getFullYear()} File-Converter</span>
        <span>Files are processed in your browser and never uploaded. Only the AI humanizer sends text to an AI service to rewrite it.</span>
      </footer>
    </div>
  )
}
