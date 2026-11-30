import { createRoot } from 'react-dom/client'
import './smooth.js'
import './styles.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)

// Website only: remove the service worker an earlier version registered.
navigator.serviceWorker?.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {})
