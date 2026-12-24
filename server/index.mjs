import {createServer} from './app.mjs'
import {lanAddress} from './access.mjs'

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const server = createServer({host})
server.listen(port, host, () => {
  const local = host === '0.0.0.0' ? 'localhost' : host
  const lan = host === '0.0.0.0' && lanAddress()
  console.log('PrintDrop running at http://' + local + ':' + server.address().port)
  if (process.env.PUBLIC_URL) console.log('Public address ' + process.env.PUBLIC_URL)
  else if (lan) console.log('Local network address http://' + lan + ':' + server.address().port)
})

function shutdown() {
  server.stopStreams()
  server.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
