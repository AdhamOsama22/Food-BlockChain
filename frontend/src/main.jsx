import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const params = new URLSearchParams(window.location.search)
const isConsumer = window.location.pathname.replace(/\/+$/, '') === '/consumer' || params.get('consumer') === '1'

if (isConsumer) {
  import('./consumer/ConsumerSite.jsx').then(({ default: ConsumerSite }) => {
    createRoot(document.getElementById('root')).render(
      <StrictMode><ConsumerSite /></StrictMode>
    )
  })
} else {
  import('./App.jsx').then(({ default: App }) => {
    createRoot(document.getElementById('root')).render(
      <StrictMode><App /></StrictMode>
    )
  })
}
