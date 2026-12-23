import nacl from 'tweetnacl'
import util from 'tweetnacl-util'

const b64 = util.encodeBase64
const unb64 = util.decodeBase64

// Sorted keys, no whitespace. Decimals must be passed as strings, e.g. lat.toFixed(6).
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  }
  if (v === undefined || (typeof v === 'number' && !Number.isSafeInteger(v))) {
    throw new Error('Cannot sign undefined or decimal numbers: send decimals as strings')
  }
  return JSON.stringify(v)
}

// Creates the key once, then reuses it from this browser.
export function generateDeviceKey() {
  let secret
  try { secret = localStorage.getItem('blindspot_key') } catch { /* storage blocked */ }
  const pair = secret ? nacl.sign.keyPair.fromSecretKey(unb64(secret)) : nacl.sign.keyPair()
  try { localStorage.setItem('blindspot_key', b64(pair.secretKey)) } catch { /* ignore */ }
  return { publicKey: b64(pair.publicKey), secretKey: pair.secretKey }
}

function sign(message, key) {
  const body = { ...message, device_pubkey: key.publicKey }
  delete body.signature
  const signature = b64(nacl.sign.detached(util.decodeUTF8(canonical(body)), key.secretKey))
  return { ...body, signature }
}
export const signAlert = sign
export const signReport = sign

// keyB64 is a shared DEMO key (32 random bytes, base64).
const aesKey = keyB64 =>
  crypto.subtle.importKey('raw', unb64(keyB64), 'AES-GCM', false, ['encrypt', 'decrypt'])

export async function encryptClip(bytes, keyB64) {
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const out = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await aesKey(keyB64), bytes)
  return { nonce: b64(nonce), ciphertext: b64(new Uint8Array(out)) }
}

export async function decryptClip({ nonce, ciphertext }, keyB64) {
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(nonce) }, await aesKey(keyB64), unb64(ciphertext))
  return new Uint8Array(out)
}
