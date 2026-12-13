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
  return <div className="detail"><span>{label}</span><strong>{value === null || value === undefined || value === '' ? 'Not available' : value}</strong></div>
}

function humanDate(value) {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC'
}

function shipmentStatus(check, exists) {
  if (!exists) return 'No shipment ID'
  if (check === 'verified') return 'Integrity verified'
  if (check === 'modified') return 'Integrity mismatch'
  if (check === 'not-anchored') return 'Not anchored on blockchain'
  if (check === 'unavailable' || check === 'unconfigured') return 'Verification unavailable'
  return 'Not verified'
}

function verificationNote(check) {
  if (check === 'verified') return 'The saved shipment details match the SHA-256 hash anchored on the blockchain.'
  if (check === 'modified') return 'Saved shipment details differ from the blockchain anchor. Do not treat this shipment as verified.'
  if (check === 'not-anchored') return 'This off-chain shipment has no matching blockchain integrity anchor.'
  return 'Shipment integrity could not be confirmed.'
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
  const registration = result?.events?.filter(event => event.name === 'BatchRegistered') || []
  const transfers = result?.events?.filter(event => event.name === 'BatchTransferred') || []
  const timeline = []
  if (batch) {
    if (registration.length) {
      for (const event of registration) {
        timeline.push({ id: `register-${event.transactionHash}`, title: 'Registered at farm' })
      }
    } else {
      timeline.push({ id: `register-state-${batch.id}`, title: 'Registered at farm' })
    }
    if (result.processing?.exists) {
      timeline.push({ id: 'processing', title: 'Processing completed' })
    }
    const addShipment = (item, index) => {
      if (!item) return
      timeline.push({
        id: `shipment-${index}-${item.recordId || item.shipmentId}`,
        title: 'Transportation recorded',
        detail: `${item.source || 'Origin'} → ${item.destination || 'Destination'}`
      })
    }
    addShipment(result.shipments[0], 0)
    const knownTransferStages = batch.stage === 'Retailer' ? 2 : batch.stage === 'Distributor' ? 1 : 0
    const visibleTransfers = Math.max(transfers.length, knownTransferStages)
    for (let index = 0; index < visibleTransfers; index++) {
      const event = transfers[index]
      timeline.push({
        id: `transfer-${event?.transactionHash || `stage-${batch.id}`}-${index}`,
        title: index === 0 ? 'Transferred to Distributor' : index === 1 ? 'Transferred to Retailer' : 'Ownership transferred'
      })
      addShipment(result.shipments[index + 1], index + 1)
    }
    for (let i = visibleTransfers + 1; i < result.shipments.length; i++) {
      addShipment(result.shipments[i], i)
    }
  }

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
          <div className="two-col">
            <section className="info-card">
              <span className="eyebrow">GROWING DETAILS</span>
              <h3>Meet the source</h3>
              <div className="details">
                <Detail label="Product" value={batch.product} />
                <Detail label="Batch ID" value={`#${batch.id}`} />
                <Detail label="Farm / origin" value={batch.farm} />
                <Detail label="Farm location" value={meta?.farmLocation} />
                <Detail label="Harvest date" value={batch.harvest} />
                <Detail label="Registered batch quantity" value={meta?.quantityKg ? `${meta.quantityKg} kg` : ''} />
                <Detail label="Farmer name" value={nameOf(result.names, batch.farmer)} />
                <Detail label="Current holder name" value={nameOf(result.names, batch.holder)} />
                <Detail label="Current supply-chain stage" value={batch.stage} />
              </div>
              {meta?.description && <p className="farm-description">{meta.description}</p>}
              {result.metaUnavailable && <p className="subtle-note">Farm details are temporarily unavailable.</p>}
            </section>
            <section className="info-card">
              <span className="eyebrow">ORGANIC CERTIFICATION</span>
              <h3>Certificate details</h3>
              <div className="certificate-head"><Status ok={Boolean(certificate?.valid)} label={productStatus} /></div>
              {certificate ? <>
                <div className="details">
                  <Detail label="Certificate number" value={certificate.number} />
                  <Detail label="Issue date" value={certificate.issue} />
                  <Detail label="Expiry date" value={certificate.expiry} />
                  <Detail label="Certifier name" value={nameOf(result.names, certificate.certifier)} />
                  <Detail label="Revoked" value={certificate.revoked ? 'Yes' : 'No'} />
                  <Detail label="Certificate status" value={certificate.valid ? 'Valid' : 'Invalid'} />
                </div>
                <a className="text-link" target="_blank" rel="noopener noreferrer" href={`${IPFS_GATEWAY}/${encodeURIComponent(certificate.cid)}`}>View original certificate PDF ↗</a>
                {!certificate.valid && <p className="consumer-warning-inline">This certificate is invalid or expired/revoked. The product must not be presented as organically certified.</p>}
              </> : <p className="subtle-note">No organic certificate has been registered for this batch. A blockchain batch record is not proof of organic certification.</p>}
            </section>
          </div>

          <section className="info-card consumer-processing-card">
            <span className="eyebrow">PROCESSING INFORMATION</span>
            <h3>Processing details</h3>
            {result.processing?.exists ? <div className="details">
              <Detail label="Processing status" value="Completed" />
              <Detail label="Processing method" value={result.processing.method} />
              <Detail label="Processed quantity" value={`${result.processing.quantity} kg`} />
              <Detail label="Processing date" value={result.processing.date} />
            </div> : <p className="subtle-note">{result.processingUnavailable ? 'Processing records are temporarily unavailable.' : 'No processing record is available for this batch.'}</p>}
          </section>

          <section className="info-card consumer-transport-section">
            <span className="eyebrow">TRANSPORTATION DETAILS</span>
            <h3>Recorded shipments and integrity checks</h3>
            <p className="subtle-note">View each shipment and its verification status.</p>
            {result.metaUnavailable && <p className="consumer-warning-inline">Transportation details are temporarily unavailable.</p>}
            {!result.metaUnavailable && result.shipments.length === 0 && <p className="subtle-note">No transportation records have been recorded for this batch.</p>}
            {result.shipments.length > 0 && <div className="consumer-shipment-list">
              {result.shipments.map((shipment, i) => {
                const check = result.checks?.[i]
                return <article className="consumer-shipment-card" key={shipment.recordId || `${shipment.shipmentId}-${i}`}>
                  <div className="consumer-shipment-top">
                    <div>
                      <span className="eyebrow">SHIPMENT {i + 1}</span>
                      <h4>{shipment.source || 'Source not recorded'} → {shipment.destination || 'Destination not recorded'}</h4>
                      <p className="subtle-note">Shipment ID: <strong>{shipment.shipmentId || 'Not recorded'}</strong></p>
                    </div>
                    <Status ok={check === 'verified'} uncertain={check === 'unavailable' || check === 'unconfigured'} label={shipmentStatus(check, shipment.shipmentId)} />
                  </div>
                  <div className="consumer-shipment-facts">
                    <Detail label="Shipment ID" value={shipment.shipmentId} />
                    <Detail label="Source" value={shipment.source} />
                    <Detail label="Destination" value={shipment.destination} />
                    <Detail label="Transporter" value={shipment.transporter} />
                    <Detail label="Quantity" value={shipment.quantity ? `${shipment.quantity} ${shipment.unit || 'kg'}` : ''} />
                    <Detail label="Dispatch time (UTC)" value={humanDate(shipment.dispatchTime)} />
                    <Detail label="Arrival time (UTC)" value={humanDate(shipment.arrivalTime)} />
                    <Detail label="Integrity status" value={shipmentStatus(check, shipment.shipmentId)} />
                  </div>
                  <p className={`consumer-shipment-note ${check === 'modified' ? 'is-warning' : ''}`}>{verificationNote(check)}</p>
                </article>
              })}
            </div>}
          </section>

          <section className="info-card consumer-journey-simple">
            <span className="eyebrow">PRODUCT HISTORY</span>
            <h3>Product journey</h3>
            {timeline.length ? <div className="journey">
              {timeline.map(item => <div className="journey-row" key={item.id}>
                <span className="journey-line-icon">✓</span>
                <div>
                  <strong>{item.title}</strong>
                  {item.detail && <p className="subtle-note">{item.detail}</p>}
                </div>
              </div>)}
            </div> : <p className="subtle-note">No journey events available yet.</p>}
          </section>
        </>}
        {!batch && !loading && !error && <div className="welcome-details"><div><span>01</span><strong>Scan the label</strong><p>Use your phone camera to scan the QR on the packaging.</p></div><div><span>02</span><strong>See the journey</strong><p>Discover the farm, shipments, and supply-chain progress.</p></div><div><span>03</span><strong>Check certification</strong><p>See whether a valid organic certificate is actually registered.</p></div></div>}
      </main>
      <footer className="footer"><div><strong>✳ OrganicTrace</strong><span>Transparency from the very first step.</span></div><small>Consumer verification · Read-only · Powered by Sepolia</small></footer>
      {scannerOpen && <ScanModal onClose={() => setScannerOpen(false)} onRead={handleScan} />}
    </div>
  )
}
