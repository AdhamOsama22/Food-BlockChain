import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const url = new URL(window.location.href)
const path = url.pathname.replace(/\/+$/, '')
const hasLegacyConsumerLink = path !== '/consumer' && url.searchParams.get('consumer') === '1'

if (hasLegacyConsumerLink) {
  url.pathname = '/consumer'
  window.location.replace(url.toString())
} else if (path === '/consumer') {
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
