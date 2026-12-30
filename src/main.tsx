import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import { App } from './app/App'
import { handleAuthLanding } from './app/authLanding'
import { ErrorBoundary } from './app/ErrorBoundary'
import { startUpdates } from './app/pwa'
import { installStaleChunkReload } from './app/staleChunk'
import { startSync } from './sync/scheduler'
import { requestPersistentStorage } from './app/storage'
import './app/theme.css'

// Before the router reads the URL: a Supabase confirmation link carries tokens in the hash.
handleAuthLanding()
void requestPersistentStorage()
startUpdates()
installStaleChunkReload()
// Background sync with Supabase; does nothing when this build has no project or nobody is signed in.
startSync()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </ErrorBoundary>
  </StrictMode>,
)
