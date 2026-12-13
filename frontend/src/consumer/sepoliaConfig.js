import { CHAIN_ID, CONTRACT_ADDRESS, PUBLIC_RPC_URL } from '../sepoliaConfig.js'
import { PROCESSING_ADDRESS } from '../processingConfig.js'

export { CHAIN_ID, CONTRACT_ADDRESS, PUBLIC_RPC_URL, PROCESSING_ADDRESS }
export const SHIPMENT_INTEGRITY_ADDRESS = import.meta.env.VITE_SHIPMENT_INTEGRITY_ADDRESS || '0x539f0b823d7a4436cf32a7978fe37c105b0561ad'
export const IPFS_GATEWAY = (import.meta.env.VITE_IPFS_GATEWAY || 'https://teal-fantastic-fowl-808.mypinata.cloud/ipfs/').replace(/\/$/, '')
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : 'http://127.0.0.1:3001')).replace(/\/$/, '')
