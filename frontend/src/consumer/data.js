import { Contract, JsonRpcProvider, sha256, toUtf8Bytes } from 'ethers'
import artifact from '../contract/OrganicFoodTraceability.json'
import { API_BASE_URL, CHAIN_ID, CONTRACT_ADDRESS, PROCESSING_ADDRESS, PUBLIC_RPC_URL, SHIPMENT_INTEGRITY_ADDRESS } from './sepoliaConfig.js'
import { canonicalShipment } from '../shipmentCanonical.mjs'
import { getBatchEvents } from '../verifiedBatchEvents.js'

const STAGES = ['Farmer', 'Distributor', 'Retailer']
const processingAbi = [
  'function foodTraceability() view returns (address)',
  'function getProcessing(uint256) view returns (tuple(address processor,uint256 receivedQuantityKg,uint256 processingDate,string processingMethod,uint256 recordedAt,uint256 recordedBlock,bool exists))'
]
const integrityAbi = [
  'function foodTraceability() view returns (address)',
  'function getAnchor(uint256,string) view returns (bytes32 digest,address recordedBy,uint64 recordedAt,bool exists)'
]

export function formatDate(seconds) {
  const value = Number(seconds)
  return value > 0 ? new Date(value * 1000).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Not available'
}

async function getJson(path) {
  const response = await fetch(`${API_BASE_URL}/api${path}`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Details unavailable (HTTP ${response.status})`)
  return response.json()
}

async function getExtra(batchId, provider) {
  const tasks = await Promise.allSettled([
    getJson(`/batches/${encodeURIComponent(batchId)}/details`),
    getJson('/participants'),
    (async () => {
      const contract = new Contract(PROCESSING_ADDRESS, processingAbi, provider)
      if ((await contract.foodTraceability()).toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) throw new Error('Processing contract mismatch')
      const result = await contract.getProcessing(BigInt(batchId))
      return result.exists ? { exists: true, method: result.processingMethod, quantity: result.receivedQuantityKg.toString(), date: formatDate(result.processingDate) } : { exists: false }
    })()
  ])
  return {
    meta: tasks[0].status === 'fulfilled' ? tasks[0].value.details || {} : null,
    names: tasks[1].status === 'fulfilled'
      ? Object.fromEntries((tasks[1].value.participants || []).map(row => [row.walletAddress?.toLowerCase(), row.name]))
      : {},
    processing: tasks[2].status === 'fulfilled' ? tasks[2].value : null,
    metaUnavailable: tasks[0].status === 'rejected',
    processingUnavailable: tasks[2].status === 'rejected'
  }
}

async function checkShipments(batchId, shipments, provider) {
  if (!shipments.length) return []
  try {
    const contract = new Contract(SHIPMENT_INTEGRITY_ADDRESS, integrityAbi, provider)
    if ((await contract.foodTraceability()).toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) throw new Error('Wrong contract')
    return await Promise.all(shipments.map(async shipment => {
      if (!shipment.shipmentId) return 'not-anchored'
      try {
        const anchor = await contract.getAnchor(BigInt(batchId), shipment.shipmentId)
        if (!anchor.exists) return 'not-anchored'
        const digest = sha256(toUtf8Bytes(canonicalShipment(shipment, batchId)))
        return digest.toLowerCase() === anchor.digest.toLowerCase() ? 'verified' : 'modified'
      } catch { return 'unavailable' }
    }))
  } catch { return shipments.map(() => 'unavailable') }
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

  const extra = await getExtra(batchId, provider)
  const shipments = Array.isArray(extra.meta?.shipments) ? extra.meta.shipments : []
  const checks = await checkShipments(batchId, shipments, provider)
  const eventNames = events?.map(event => event.name) || []
  const stages = [
    { label: 'Farm', ok: eventNames.includes('BatchRegistered'), available: !historyUnavailable },
    { label: 'Processing', ok: extra.processing?.exists || false, available: !extra.processingUnavailable },
    { label: 'Transportation', ok: shipments.length > 0 && checks.every(status => status === 'verified'), available: !extra.metaUnavailable, detail: checks.some(status => status === 'modified') ? 'Mismatch' : shipments.length === 0 ? 'Not recorded' : checks.some(status => status === 'unavailable') ? 'Unavailable' : checks.every(status => status === 'verified') ? 'Verified' : 'Recorded' },
    { label: 'Distribution', ok: eventNames.filter(name => name === 'BatchTransferred').length >= 1, available: !historyUnavailable },
    { label: 'Retail', ok: eventNames.filter(name => name === 'BatchTransferred').length >= 2, available: !historyUnavailable }
  ]

  return { batch, certificate, events, stages, ...extra, checks, shipments, historyUnavailable }
}
