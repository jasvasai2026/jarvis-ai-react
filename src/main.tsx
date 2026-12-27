import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { Jarvis } from './jarvis'
import { services } from './services'
import './jarvis/maya-theme.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Jarvis look="maya-os" {...services} />
  </StrictMode>,
)
