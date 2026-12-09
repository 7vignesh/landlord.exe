import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutBucketEncryptionCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { ServerConfig } from './config'
import { awsCredentialProvider } from './credentials'

/** Storage refused or could not confirm a promotion; nothing was committed. */
export class PromotionError extends Error {
  constructor(reason: string) {
    super(`promotion failed: ${reason}`)
    this.name = 'PromotionError'
  }
}

/** Evidence storage on S3 (MinIO locally). Every object is SSE-S3 encrypted and reached only through presigned URLs. */
export class EvidenceBucket {
  readonly client: S3Client
  readonly bucket: string
  readonly ttl: number

  constructor(config: ServerConfig) {
    this.bucket = config.bucket
    this.ttl = config.urlTtlSeconds
    this.client = new S3Client({
      region: config.region,
      endpoint: config.s3Endpoint,
      forcePathStyle: Boolean(config.s3Endpoint),
      credentials: awsCredentialProvider(config),
      // Presigned browser uploads must not depend on SDK-added CRC checksums; the SHA-256 below is explicit.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    })
  }

  /** Local only: create the bucket with default SSE-S3 encryption. In the cloud the bucket already exists. */
  async ensureLocalBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }))
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }))
    }
    await this.client.send(
      new PutBucketEncryptionCommand({
        Bucket: this.bucket,
        ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }] },
      }),
    )
  }

  /**
   * A presigned PUT. The browser must send exactly these headers: SSE-S3 and the SHA-256 of the file,
   * so storage itself rejects any bytes that differ from the hash the browser sealed.
   */
  async presignUpload(key: string, mime: string, sha256Hex: string, bytes: number) {
    const checksum = Buffer.from(sha256Hex, 'hex').toString('base64')
    const headers = {
      'content-type': mime,
      'x-amz-server-side-encryption': 'AES256',
      'x-amz-checksum-sha256': checksum,
    }
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: mime, ContentLength: bytes, ServerSideEncryption: 'AES256', ChecksumSHA256: checksum }),
      {
        expiresIn: this.ttl,
        unhoistableHeaders: new Set(['x-amz-server-side-encryption', 'x-amz-checksum-sha256']),
        // The signature covers the exact body length, so storage itself refuses any other size.
        signableHeaders: new Set(['content-length']),
      },
    )
    return { url, headers }
  }

  /** ttachment makes the browser save the file instead of displaying it (used for documents). */
  presignDownload(key: string, options: { attachment?: boolean } = {}): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ...(options.attachment ? { ResponseContentDisposition: 'attachment' } : {}) }),
      { expiresIn: this.ttl },
    )
  }

  async head(key: string) {
    // ChecksumMode makes S3 return the stored SHA-256, so callers can prove it matches the sealed hash.
    return this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key, ChecksumMode: 'ENABLED' }))
  }

  /** Reads an object whose size is already known. Also returns its ETag, so a later copy can insist on this exact version. */
  async readExact(key: string, expectedBytes: number): Promise<{ status: 'ok'; bytes: Uint8Array; etag: string } | { status: 'missing' } | { status: 'size'; actual: number }> {
    let length: number
    try {
      length = Number((await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }))).ContentLength ?? -1)
    } catch (e) {
      const name = (e as { name?: string }).name
      if (name === 'NotFound' || name === 'NoSuchKey') return { status: 'missing' }
      throw e
    }
    if (length !== expectedBytes) return { status: 'size', actual: length }
    let out
    try {
      out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
    } catch (e) {
      // Deleted between the HEAD and the GET (for example by a concurrent purge).
      const name = (e as { name?: string }).name
      if (name === 'NotFound' || name === 'NoSuchKey') return { status: 'missing' }
      throw e
    }
    const bytes = await out.Body!.transformToByteArray()
    // Re-check what was actually read: the object may have been replaced after the HEAD.
    if (bytes.length !== expectedBytes) return { status: 'size', actual: bytes.length }
    return { status: 'ok', bytes, etag: out.ETag ?? '' }
  }

  /**
   * Server-side copy of a validated staged object to its permanent key. `CopySourceIfMatch` makes storage refuse the
   * copy if the staged object changed after it was validated. The copy is then checked for length and SHA-256.
   * Throws PromotionError when storage refuses or the copy does not match.
   */
  async promote(stagingKey: string, permanentKey: string, etag: string, sha256Hex: string, bytes: number): Promise<void> {
    if (!etag) throw new PromotionError('no_etag')
    try {
      await this.client.send(
        new CopyObjectCommand({
          Bucket: this.bucket,
          Key: permanentKey,
          CopySource: `${this.bucket}/${stagingKey.split('/').map(encodeURIComponent).join('/')}`,
          CopySourceIfMatch: etag,
          MetadataDirective: 'COPY',
          ServerSideEncryption: 'AES256',
          ChecksumAlgorithm: 'SHA256',
        }),
      )
    } catch (e) {
      const name = (e as { name?: string }).name ?? ''
      if (name === 'PreconditionFailed' || name === 'NoSuchKey' || name === 'NotFound') throw new PromotionError(name)
      throw e
    }
    const head = await this.head(permanentKey)
    const expected = Buffer.from(sha256Hex, 'hex').toString('base64')
    if (Number(head.ContentLength) !== bytes || (head.ChecksumSHA256 !== undefined && head.ChecksumSHA256.split('-')[0] !== expected)) {
      await this.delete(permanentKey).catch(() => undefined)
      throw new PromotionError('copy_mismatch')
    }
  }

  /** Keys under `prefix`. */
  async list(prefix: string, max = 1000): Promise<string[]> {
    const out: string[] = []
    let token: string | undefined
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }))
      for (const o of page.Contents ?? []) if (o.Key) out.push(o.Key)
      token = page.IsTruncated && out.length < max ? page.NextContinuationToken : undefined
    } while (token)
    return out
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
  }

  /** Deletes every object under `prefix`. Returns how many were removed. */
  async deletePrefix(prefix: string): Promise<number> {
    let removed = 0
    let token: string | undefined
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }))
      const keys = (page.Contents ?? []).map((o) => o.Key).filter((k): k is string => Boolean(k))
      if (keys.length) {
        await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }))
        removed += keys.length
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (token)
    return removed
  }

  async count(prefix: string): Promise<number> {
    const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix }))
    return page.KeyCount ?? 0
  }
}
