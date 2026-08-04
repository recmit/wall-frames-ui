import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

/*
 * Ask the browser not to evict our IndexedDB. This matters a lot here: Safari
 * clears script-writable storage for ordinary websites after 7 days of no
 * visits, which would silently wipe someone's project. Granted automatically
 * for installed/bookmarked sites; when it isn't, "Save to file" is the backup.
 */
void navigator.storage?.persist?.()

// Offline shell — only in production, so the dev server keeps hot-reloading.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  })
}
