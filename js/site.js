export function apiUrl(path) {
  return new URL(String(path).replace(/^\//, ''), document.baseURI).href
}

export function pageUrl(path, hash) {
  const url = new URL(path, document.baseURI)
  if (hash) url.hash = String(hash).replace(/^#/, '')
  return url.href
}

let qrLib = null

export async function qrDataUrl(text) {
  qrLib ||= import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm')
  const mod = await qrLib
  const QRCode = mod.default || mod
  return QRCode.toDataURL(text, {
    width: 360,
    margin: 1,
    errorCorrectionLevel: 'L',
    color: { dark: '#2c2416', light: '#fffaf3' },
  })
}
