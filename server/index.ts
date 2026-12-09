import { createServer } from 'node:http'
import { createApp } from './app'
import { loadConfig } from './config'
import { EvidenceBucket } from './s3'

/**
 * Entrypoint. `npm run dev` runs it with tsx; the Amplify Gen 3 Node.js adapter loads the built
 * `dist-server/index.js` by import, sets HOST/PORT from AWS_LAMBDA_HTTP_ENDPOINT, then waits for the
 * port to answer. So this file must start listening unconditionally when it is loaded, not only when
 * `node` names it as argv[1]. The adapter's entry is `compute/default/index.js`, so an argv check would
 * leave the server never listening and the deploy would fail.
 */
async function main() {
  const config = loadConfig()
  const bucket = new EvidenceBucket(config)
  if (config.local) await bucket.ensureLocalBucket()
  const server = createServer(createApp(config, bucket))
  server.listen(config.port, config.host, () => {
    console.log(
      `[api] listening on http://${config.host}:${config.port} (backend ${config.backendUrl}, bucket ${config.bucket}${config.s3Endpoint ? ` at ${config.s3Endpoint}` : ''})`,
    )
  })
}

main().catch((e) => {
  console.error('[api] failed to start:', e instanceof Error ? e.message : e)
  process.exit(1)
})
