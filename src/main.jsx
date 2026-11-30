import { createRoot } from 'react-dom/client'
import './smooth.js'
import './styles.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)

// Service worker = Android "Share → File-Converter" support. Production only, so dev never caches.
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {})

// Keep the browser's install prompt so the nav can offer "Install app".
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e; dispatchEvent(new Event('fc:installable')) })
