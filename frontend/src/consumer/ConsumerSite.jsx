import './ConsumerSite.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { CHAIN_ID, CONTRACT_ADDRESS, IPFS_GATEWAY } from './sepoliaConfig.js'
import { loadBatch } from './data.js'

function parseQrValue(value) {
  const text = String(value || '').trim()
  if (/^[1-9]\d*$/.test(text)) return text
  let url
  try { url = new URL(text) } catch { throw new Error('This QR code does not contain an OrganicTrace link.') }
  const params = url.searchParams
  const id = params.get('batch')
  if (params.get('consumer') !== '1' || !id || !/^[1-9]\d*$/.test(id)) throw new Error('This is not a valid OrganicTrace product QR code.')
  if (params.has('chain') && params.get('chain') !== String(CHAIN_ID)) throw new Error('This QR code belongs to another blockchain.')
  if (params.has('contract') && params.get('contract').toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) throw new Error('This QR code points to a different traceability contract.')
  return id
}

function nameOf(names, address) {
  return names[address?.toLowerCase()] || 'Not available'
}

function ScanModal({ onClose, onRead }) {
  const qrRef = useRef(null)
  const [message, setMessage] = useState('Point your camera at the product QR code.')
  const [running, setRunning] = useState(false)

  useEffect(() => {
    let disposed = false
    const reader = new Html5Qrcode('organictrace-camera-reader', { verbose: false })
    qrRef.current = reader
    const start = async () => {
      try {
        await reader.start(
          { facingMode: 'environment' },
          { fps: 8, qrbox: (w, h) => ({ width: Math.min(270, Math.floor(w * 0.78)), height: Math.min(270, Math.floor(h * 0.78)) }) },
          text => {
            if (!disposed) {
              try { onRead(parseQrValue(text)) }
              catch (err) { setMessage(err.message) }
            }
          },
          () => {}
        )
        if (!disposed) setRunning(true)
      } catch (err) {
        if (!disposed) setMessage(err.message || 'Camera unavailable. Check camera permission or choose an image.')
      }
    }
    start()
    return () => {
      disposed = true
      if (reader.isScanning) reader.stop().catch(() => {}).finally(() => reader.clear().catch(() => {}))
      else reader.clear().catch(() => {})
    }
  }, [onRead])

  const scanImage = async event => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const reader = qrRef.current
      if (reader?.isScanning) await reader.stop()
      const scanned = await reader.scanFile(file, true)
      onRead(parseQrValue(scanned))
    } catch (err) { setMessage(err.message || 'Could not read a QR code from that image.') }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <section className="scan-modal" role="dialog" aria-modal="true" aria-label="Scan a product QR code">
        <header className="modal-top"><div><span className="eyebrow">PRODUCT VERIFICATION</span><h2>Scan your product</h2></div><button className="round-close" onClick={onClose} aria-label="Close scanner">×</button></header>
        <div className="camera-window" id="organictrace-camera-reader" />
        <p className="scanner-message" role="status">{running ? 'Camera is ready. Hold the QR code inside the frame.' : message}</p>
        <label className="scan-upload"><input type="file" accept="image/*" onChange={scanImage} />Upload a QR image instead</label>
        <p className="scanner-help">Camera access needs permission and works on localhost or HTTPS websites.</p>
      </section>
    </div>
  )
}

function Status({ ok, uncertain, label }) {
  return <span className={`status ${uncertain ? 'unknown' : ok ? 'good' : 'waiting'}`}>{label || (uncertain ? 'Unavailable' : ok ? 'Verified' : 'Not confirmed')}</span>
}

function Detail({ label, value }) {
  return <div className="detail"><span>{label}</span><strong>{value || 'Not available'}</strong></div>
}

export default function App() {
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get('batch') || '')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)

  const verify = useCallback(async (raw) => {
    const batchId = String(raw || '').trim()
    setError('')
    setLoading(true)
    setResult(null)
    setId(batchId)
    try {
      const data = await loadBatch(batchId)
      setResult(data)
      const url = new URL(window.location.href)
      url.searchParams.set('batch', batchId)
      window.history.replaceState(null, '', url)
    } catch (err) {
      setError(err.shortMessage || err.message || 'Unable to verify this product.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams(window.location.search)
    const batch = params.get('batch')
    if (!batch) return () => { cancelled = true }
    const chain = params.get('chain')
    const contract = params.get('contract')
    Promise.resolve().then(() => {
      if (cancelled) return
      if ((chain && chain !== String(CHAIN_ID)) || (contract && contract.toLowerCase() !== CONTRACT_ADDRESS.toLowerCase())) {
        setError('This QR code belongs to a different blockchain or contract.')
      } else {
        verify(batch)
      }
    })
    return () => { cancelled = true }
  }, [verify])

  const handleScan = useCallback(batchId => {
    setScannerOpen(false)
    verify(batchId)
  }, [verify])

  const batch = result?.batch
  const certificate = result?.certificate
  const meta = result?.meta
  const imagesrc = meta?.imageCid && /^[a-zA-Z0-9]+$/.test(meta.imageCid) ? `${IPFS_GATEWAY}/${meta.imageCid}` : ''
  const productStatus = certificate?.valid ? 'Organic certified' : certificate ? 'Certification not valid' : 'Certificate not registered'

  return (
    <div className="site">
      <header className="topbar"><div className="top-inner"><div className="brand"><span className="brand-icon">✳</span><div><strong>OrganicTrace</strong><small>Know your food. Trust its journey.</small></div></div><span className="live-dot"><i /> Public verification</span></div></header>
      <main>
        <section className="hero"><div className="hero-text"><span className="eyebrow light">FARM TO FORK · MADE TRANSPARENT</span><h1>Every product<br />has a <em>story.</em></h1><p>Scan the QR code on your food to explore its origin, supply-chain journey, and real organic certification status.</p><div className="hero-trust"><span>✦ No account needed</span><span>✦ Read-only verification</span></div></div><div className="hero-panel"><div className="leaf-symbol">✳</div><div><strong>Your food, your confidence.</strong><span>Trace it back to the source in seconds.</span></div></div></section>
        <section className="scan-card" aria-label="Find your product"><div className="scan-heading"><span className="eyebrow">START HERE</span><h2>Discover what's behind the label</h2><p>Scan the code on your packaging or enter the batch number.</p></div><div className="scan-controls"><button type="button" className="scan-button" onClick={() => setScannerOpen(true)}><span className="scan-symbol">▦</span><strong>Scan QR code</strong><small>Open camera</small></button><div className="scan-divider">or</div><form onSubmit={e => { e.preventDefault(); verify(id) }}><label htmlFor="batch">Batch number</label><div className="input-row"><input id="batch" type="number" value={id} min="1" step="1" onChange={e => setId(e.target.value)} placeholder="e.g. 10" required /><button type="submit" disabled={loading}>{loading ? 'Checking…' : 'Verify product'}</button></div></form></div></section>
        {error && <div role="alert" className="error-banner"><strong>Unable to verify product</strong><span>{error}</span></div>}
        {loading && <div className="loading-card" role="status"><span className="spinner" /> Checking product records…</div>}
        {batch && <>
          <section className="product-highlight"><div className="product-photo">{imagesrc ? <img src={imagesrc} alt={`${batch.product} from ${batch.farm}`} /> : <div className="photo-placeholder">✳</div>}</div><div className="product-intro"><span className="eyebrow light">PRODUCT PROFILE · BATCH #{batch.id}</span><h2>{batch.product}</h2><p>Grown at <strong>{batch.farm}</strong></p><div className="product-labels"><span>Harvested {batch.harvest}</span><span>Current stage: {batch.stage}</span></div><div className="certification-status"><span className="cert-icon">{certificate?.valid ? '✓' : '!'}</span><div><strong>{productStatus}</strong><small>{certificate?.valid ? 'Certificate status confirmed by the smart contract' : 'This product must not be presented as organically certified.'}</small></div></div></div></section>
          <section className="section-title"><span className="eyebrow">TRACEABLE JOURNEY</span><h2>From farm to shelf.</h2><p>Only recorded and verifiable steps are shown as complete.</p></section>
          <div className="stage-grid">{result.stages.map((step, i) => <div className="stage" key={step.label}><div className="stage-number">0{i + 1}</div><div className={`stage-dot ${step.ok ? 'done' : ''}`}>{step.ok ? '✓' : '·'}</div><strong>{step.label}</strong><Status ok={step.ok} uncertain={!step.available} label={step.detail && !step.ok ? step.detail : undefined} /></div>)}</div>
          <div className="two-col"><section className="info-card"><span className="eyebrow">GROWING DETAILS</span><h3>Meet the source</h3><div className="details"><Detail label="Farm" value={batch.farm} /><Detail label="Location" value={meta?.farmLocation} /><Detail label="Harvest date" value={batch.harvest} /><Detail label="Quantity" value={meta?.quantityKg ? `${meta.quantityKg} kg` : ''} /><Detail label="Farmer" value={nameOf(result.names, batch.farmer)} /><Detail label="Current holder" value={nameOf(result.names, batch.holder)} /></div>{meta?.description && <p className="farm-description">{meta.description}</p>}{result.metaUnavailable && <p className="subtle-note">Some farm details are temporarily unavailable.</p>}</section><section className="info-card"><span className="eyebrow">ORGANIC CERTIFICATION</span><h3>Certificate details</h3><div className="certificate-head"><Status ok={Boolean(certificate?.valid)} label={productStatus} /></div>{certificate ? <><div className="details"><Detail label="Certificate number" value={certificate.number} /><Detail label="Issue date" value={certificate.issue} /><Detail label="Expiry date" value={certificate.expiry} /><Detail label="Certifier" value={nameOf(result.names, certificate.certifier)} /><Detail label="Revoked" value={certificate.revoked ? 'Yes' : 'No'} /></div><a className="text-link" target="_blank" rel="noopener noreferrer" href={`${IPFS_GATEWAY}/${encodeURIComponent(certificate.cid)}`}>View original PDF ↗</a></> : <p className="subtle-note">No organic certificate has been registered for this batch.</p>}</section></div>
          <section className="info-card"><span className="eyebrow">PRODUCT HISTORY</span><h3>Recorded journey</h3>{result.events?.length ? <div className="journey">{result.events.map((event, i) => <div className="journey-row" key={`${event.transactionHash}-${i}`}><span className="journey-line-icon">✓</span><div><strong>{event.name === 'BatchRegistered' ? 'Registered at farm' : event.name === 'BatchTransferred' ? 'Ownership transferred' : event.name === 'CertificateRegistered' ? 'Certificate registered' : 'Certificate revoked'}</strong><small>Sepolia · Block {event.blockNumber}</small></div></div>)}</div> : <p className="subtle-note">{result.historyUnavailable ? 'History is temporarily unavailable.' : 'No timeline events available yet.'}</p>}{result.processing?.exists && <p className="subtle-note">Processing recorded: {result.processing.method} · {result.processing.quantity} kg · {result.processing.date}</p>}{result.shipments.length > 0 && <><h4>Transportation records</h4>{result.shipments.map((shipment, i) => <div className="shipment" key={shipment.recordId || `${shipment.shipmentId}-${i}`}><div><strong>{shipment.source} → {shipment.destination}</strong><small>Shipment {shipment.shipmentId} · {shipment.transporter}</small></div><Status ok={result.checks[i] === 'verified'} label={result.checks[i] === 'verified' ? 'Integrity verified' : result.checks[i] === 'modified' ? 'Mismatch' : 'Not verified'} /></div>)}</> }</section>
          <div className="verification-foot"><span>✓ Data read from Ethereum Sepolia</span><span>Blockchain records are read-only</span></div>
        </>}
        {!batch && !loading && !error && <div className="welcome-details"><div><span>01</span><strong>Scan the label</strong><p>Use your phone camera to scan the QR on the packaging.</p></div><div><span>02</span><strong>See the journey</strong><p>Discover the farm, shipments, and supply-chain progress.</p></div><div><span>03</span><strong>Check certification</strong><p>See whether a valid organic certificate is actually registered.</p></div></div>}
      </main>
      <footer className="footer"><div><strong>✳ OrganicTrace</strong><span>Transparency from the very first step.</span></div><small>Consumer verification · Read-only · Powered by Sepolia</small></footer>
      {scannerOpen && <ScanModal onClose={() => setScannerOpen(false)} onRead={handleScan} />}
    </div>
  )
}
