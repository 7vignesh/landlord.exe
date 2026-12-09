import type { AwsCredentialIdentity, AwsCredentialIdentityProvider } from '@aws-sdk/types'
import { fromEnv } from '@aws-sdk/credential-providers/dist-es/fromEnv'
import { fromHttp } from '@aws-sdk/credential-provider-http/dist-es/fromHttp/fromHttp'
import type { ServerConfig } from './config'

/**
 * Credentials for the deployed server's AWS calls (S3, and the service_role signature on the
 * backend). Amplify compute runs under the environment's role; the standard Lambda environment
 * variables carry it. If they are absent, the ECS/container credential endpoint and then IMDS
 * are tried. No shared config, SSO or `~/.aws` lookup is used: that would make the adapter's
 * dependency tracer glob the build machine's home directory.
 */
export function awsCredentialProvider(config: ServerConfig): AwsCredentialIdentityProvider {
  if (config.local) {
    const credentials = config.s3Credentials ?? { accessKeyId: 'local', secretAccessKey: 'local' }
    return async () => credentials
  }

  let cached: AwsCredentialIdentity | undefined
  return async () => {
    if (cached && (!cached.expiration || cached.expiration.getTime() - Date.now() > 60_000)) return cached
    const attempts: { name: string; load: () => Promise<AwsCredentialIdentity> }[] = [
      { name: 'environment', load: () => fromEnv()() },
      ...(process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI
        ? [{ name: 'container', load: () => fromHttp()() }]
        : []),
      ...(process.env.AWS_EC2_METADATA_DISABLED === 'true' ? [] : [{ name: 'IMDS', load: fromImds }]),
    ]
    const errors: string[] = []
    for (const attempt of attempts) {
      try {
        cached = await attempt.load()
        return cached
      } catch (e) {
        errors.push(`${attempt.name}: ${e instanceof Error ? e.message : 'unavailable'}`)
      }
    }
    throw new Error(`No AWS credentials for the environment role (${errors.join('; ')})`)
  }
}

/** Minimal IMDSv2 client. Used only where no environment or container credentials exist. */
async function fromImds(): Promise<AwsCredentialIdentity> {
  const base = 'http://169.254.169.254/latest'
  const timeout = () => AbortSignal.timeout(1500)
  const tokenRes = await fetch(`${base}/api/token`, {
    method: 'PUT',
    headers: { 'x-aws-ec2-metadata-token-ttl-seconds': '60' },
    signal: timeout(),
  })
  if (!tokenRes.ok) throw new Error(`IMDS token HTTP ${tokenRes.status}`)
  const token = await tokenRes.text()
  const headers = { 'x-aws-ec2-metadata-token': token }
  const roleRes = await fetch(`${base}/meta-data/iam/security-credentials/`, { headers, signal: timeout() })
  if (!roleRes.ok) throw new Error(`IMDS role HTTP ${roleRes.status}`)
  const role = (await roleRes.text()).trim().split('\n')[0]
  const credRes = await fetch(`${base}/meta-data/iam/security-credentials/${role}`, { headers, signal: timeout() })
  if (!credRes.ok) throw new Error(`IMDS credentials HTTP ${credRes.status}`)
  const c = (await credRes.json()) as { AccessKeyId: string; SecretAccessKey: string; Token: string; Expiration?: string }
  return {
    accessKeyId: c.AccessKeyId,
    secretAccessKey: c.SecretAccessKey,
    sessionToken: c.Token,
    expiration: c.Expiration ? new Date(c.Expiration) : undefined,
  }
}
