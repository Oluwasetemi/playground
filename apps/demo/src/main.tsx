import { PlaygroundEngine } from '@setemiojo/playground-core'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

void PlaygroundEngine.preboot().catch(() => {})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
