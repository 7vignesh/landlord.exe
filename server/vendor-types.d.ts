// The AWS credential packages ship type declarations under dist-types, but subpath imports do not
// resolve them automatically (the packages have no `exports` map). Declare the two subpaths used.
declare module '@aws-sdk/credential-providers/dist-es/fromEnv' {
  import type { AwsCredentialIdentityProvider } from '@aws-sdk/types'
  export const fromEnv: (init?: { logger?: unknown }) => AwsCredentialIdentityProvider
}

declare module '@aws-sdk/credential-provider-http/dist-es/fromHttp/fromHttp' {
  import type { AwsCredentialIdentityProvider } from '@aws-sdk/types'
  export const fromHttp: (init?: Record<string, unknown>) => AwsCredentialIdentityProvider
}
