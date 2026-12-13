import { Contract, JsonRpcProvider } from 'ethers'
import artifact from '../contract/OrganicFoodTraceability.json'
import { CHAIN_ID, CONTRACT_ADDRESS, PUBLIC_RPC_URL } from './sepoliaConfig.js'
import { fetchBatchMetadata } from '../BatchMetadata.jsx'
import { loadProcessing, processingConfigured } from '../processingConfig.js'
import { verifyShipmentIntegrity } from '../shipmentIntegrity.js'
import { getBatchEvents } from '../verifiedBatchEvents.js'

const STAGES = ['Farmer', 'Distributor', 'Retailer']

export function formatDate(seconds) {
  const value = Number(seconds)
  return value > 0 ? new Date(value * 1000).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Not available'
}

async function getJson(path) {
  const base = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : 'http://127.0.0.1:3001')).replace(/\/$/, '')
  const response = await fetch(`${base}/api${path}`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Details unavailable (HTTP ${response.status})`)
  return response.json()
}

async function getExtra(batchId) {
  const tasks = await Promise.allSettled([
    fetchBatchMetadata(batchId),
    getJson('/participants'),
    processingConfigured ? loadProcessing(batchId) : Promise.resolve({ configured: false, exists: false })
  ])
  const rawProcessing = tasks[2].status === 'fulfilled' ? tasks[2].value : null
  return {
    meta: tasks[0].status === 'fulfilled' ? tasks[0].value.details || {} : null,
    names: tasks[1].status === 'fulfilled'
      ? Object.fromEntries((tasks[1].value.participants || []).map(row => [row.walletAddress?.toLowerCase(), row.name]))
      : {},
    processing: rawProcessing?.exists ? {
      ...rawProcessing,
      quantity: rawProcessing.quantityKg,
      date: formatDate(rawProcessing.date)
    } : rawProcessing,
    metaUnavailable: tasks[0].status === 'rejected',
    processingUnavailable: tasks[2].status === 'rejected' || !processingConfigured
  }
}

async function checkShipments(batchId, shipments) {
  return Promise.all(shipments.map(async shipment => {
    if (!shipment?.shipmentId) return 'not-anchored'
    try {
      const result = await verifyShipmentIntegrity(batchId, shipment)
      return result.status
    } catch {
      return 'unavailable'
    }
  }))
}

export async function loadBatch(batchId) {
  if (!/^[1-9]\d*$/.test(String(batchId))) throw new Error('Enter a valid batch number.')
  const provider = new JsonRpcProvider(PUBLIC_RPC_URL, Number(CHAIN_ID), { staticNetwork: true })
  const contract = new Contract(CONTRACT_ADDRESS, artifact.abi, provider)
  if (await provider.getCode(CONTRACT_ADDRESS) === '0x') throw new Error('Blockchain unavailable. Try again later.')
  const id = BigInt(batchId)
  const count = await contract.nextBatchId()
  if (id >= count) throw new Error(`Batch #${batchId} does not exist.`)
  const raw = await contract.batches(id)
  if (!raw.exists) throw new Error(`Batch #${batchId} does not exist.`)

  const batch = {
    id: String(batchId), product: raw.productName, farm: raw.farmName,
    harvest: formatDate(raw.harvestDate), farmer: raw.farmer,
    holder: raw.currentHolder, stage: STAGES[Number(raw.stage)] || 'Unknown'
  }

  let certificate = null
  try {
    const cert = await contract.getCertificate(id)
    if (cert.exists) {
      certificate = {
        number: cert.certificateNumber, cid: cert.ipfsCid, hash: cert.fileHash,
        issue: formatDate(cert.issueDate), expiry: formatDate(cert.expiryDate),
        certifier: cert.certifier, revoked: cert.revoked,
        valid: Boolean(await contract.isCertificateValid(id))
      }
    }
  } catch (err) {
    const description = [err.reason, err.shortMessage, err.message].filter(Boolean).join(' ')
    if (!/Certificate does not exist/i.test(description)) throw err
  }

  let events = null
  let historyUnavailable = false
  try { events = await getBatchEvents(contract.interface, batchId, CONTRACT_ADDRESS) }
  catch { historyUnavailable = true }

  const extra = await getExtra(batchId)
  const shipments = Array.isArray(extra.meta?.shipments) ? extra.meta.shipments : []
  const checks = await checkShipments(batchId, shipments)
  const eventNames = events?.map(event => event.name) || []
  const mismatch = checks.includes('modified')
  const verificationUnavailable = checks.some(status => status === 'unavailable' || status === 'unconfigured')
  const allVerified = shipments.length > 0 && checks.length === shipments.length && checks.every(status => status === 'verified')
  const transportationDetail = extra.metaUnavailable
    ? 'Records unavailable'
    : shipments.length === 0
      ? 'Not recorded'
      : mismatch
        ? 'Integrity mismatch'
        : allVerified
          ? 'Integrity verified'
          : verificationUnavailable
            ? 'Recorded · verification unavailable'
            : 'Recorded · not fully verified'
  const stages = [
    { label: 'Farm', ok: eventNames.includes('BatchRegistered'), available: !historyUnavailable },
    { label: 'Processing', ok: Boolean(extra.processing?.exists), available: !extra.processingUnavailable },
    { label: 'Transportation', ok: allVerified, recorded: shipments.length > 0, available: !extra.metaUnavailable, detail: transportationDetail },
    { label: 'Distribution', ok: eventNames.filter(name => name === 'BatchTransferred').length >= 1, available: !historyUnavailable },
    { label: 'Retail', ok: eventNames.filter(name => name === 'BatchTransferred').length >= 2, available: !historyUnavailable }
  ]

  return { batch, certificate, events, stages, ...extra, checks, shipments, historyUnavailable }
}
