import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { applyTheme } from './lib/theme'
import { watchVersion } from './lib/newVersion'

applyTheme()
watchVersion()

createRoot(document.getElementById('root')).render(
  <StrictMode><Suspense fallback={null}><App /></Suspense></StrictMode>
)
