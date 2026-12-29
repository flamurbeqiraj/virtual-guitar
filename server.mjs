import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import { readFileSync, readdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'

const devices = Object.values(networkInterfaces()).flat()
const ip = process.argv[2] || devices.find(n => !n.internal && n.family === 'IPv4' && n.address.startsWith('192.168.'))?.address
const lan = devices.find(n => n.address === ip && n.family === 'IPv4' && !n.internal)
if (!lan || !/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) throw Error('Choose a local IPv4 address with npm start -- <address>')
const certs = join(process.env.LOCALAPPDATA, 'Airstrings')
const types = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.wasm':'application/wasm',
  '.css':'text/css', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.task':'application/octet-stream'}

// Serve the build only. Never expose development files, credentials, or a
// directory listing. Neither endpoint accepts video, audio, or other uploads.
const files = new Map()
for (const name of ['index.html','logo.svg','hand_landmarker.task', ...readdirSync('dist/assets').map(file => 'assets/' + file)]) {
  const type = types[name.slice(name.lastIndexOf('.'))]
  if (type) files.set('/' + name, {type, data:readFileSync(join('dist', name))})
}
files.set('/', files.get('/index.html'))
const ipv4 = s => s.split('.').reduce((a,b) => (a << 8) | +b, 0)
function respond(req, res) {
  const client = req.socket.remoteAddress
  if (client !== '127.0.0.1' && ((ipv4(client) ^ ipv4(ip)) & ipv4(lan.netmask)) !== 0) {
    res.writeHead(403).end()
    return
  }
  const asset = files.get(req.url.split('?')[0])
  if (!asset || !['GET','HEAD'].includes(req.method)) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, {
    'Content-Type': asset.type, 'Content-Length': asset.data.length,
    'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'camera=(self), microphone=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; media-src 'self' blob:; frame-ancestors 'none'",
  })
  res.end(asset.data)
}
const options = {
  cert: readFileSync(join(certs, ip + '.pem')),
  key: readFileSync(join(certs, ip + '-key.pem')),
}
https(options, respond).listen(8443, ip, () => console.log('LAN  https://' + ip + ':8443/'))
http(respond).listen(8080, '127.0.0.1', () => console.log('PC   http://127.0.0.1:8080/'))
