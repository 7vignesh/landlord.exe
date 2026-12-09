/**
 * Stands in for the AWS SDK's default credential chain in the server bundle. That chain reads
 * `~/.aws` and the home directory, which makes the adapter's dependency tracer glob it. Every AWS
 * client this server creates is given explicit credentials from `server/credentials.ts`, so this
 * default is never used; it fails loudly if that ever changes.
 */
export function defaultProvider() {
  return async () => {
    throw new Error('AWS default credential chain is disabled in this bundle; pass explicit credentials.')
  }
}

export default { defaultProvider }
