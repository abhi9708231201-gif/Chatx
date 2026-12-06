import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';

interface S3Config {
  endpoint: URL;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function getS3Config(): S3Config | null {
  const endpointRaw = (process.env.STORAGE_ENDPOINT || '').trim();
  const bucket = (process.env.STORAGE_BUCKET || '').trim();
  const accessKeyId = (process.env.STORAGE_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.STORAGE_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.STORAGE_REGION || 'auto').trim() || 'auto';
  if (!endpointRaw || !bucket || !accessKeyId || !secretAccessKey) return null;
  try {
    const endpoint = new URL(endpointRaw);
    if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') return null;
    return { endpoint, bucket, region, accessKeyId, secretAccessKey };
  } catch {
    return null;
  }
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeRfc3986Path(pathname: string): string {
  return pathname
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function signS3Request(params: {
  cfg: S3Config;
  method: 'PUT' | 'GET' | 'DELETE';
  objectKey: string;
  payloadHash: string;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const { cfg, method, objectKey, payloadHash, contentType } = params;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const basePath = cfg.endpoint.pathname.replace(/\/+$/, '');
  const canonicalUri = encodeRfc3986Path(`${basePath}/${cfg.bucket}/${objectKey}`.replace(/\/+/g, '/'));
  const targetUrl = new URL(canonicalUri, cfg.endpoint.origin).toString();

  const headerMap: Record<string, string> = {
    host: cfg.endpoint.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) {
    headerMap['content-type'] = contentType;
  }

  const sortedKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) {
    outHeaders['Content-Type'] = contentType;
  }
  return { url: targetUrl, headers: outHeaders };
}

export function isExternalCloudStorageConfigured(): boolean {
  return getS3Config() !== null;
}

export async function storeMediaObject(
  uploadsDir: string,
  fileId: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const cfg = getS3Config();
  if (cfg) {
    const { url, headers } = signS3Request({
      cfg,
      method: 'PUT',
      objectKey: `uploads/${fileId}`,
      payloadHash: sha256Hex(buffer),
      contentType,
    });
    const resp = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(buffer),
    });
    if (!resp.ok) {
      throw new Error(`Cloud object storage upload failed (${resp.status}).`);
    }
    return;
  }

  const targetPath = path.resolve(uploadsDir, fileId);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.writeFileSync(targetPath, buffer);
}

export async function removeMediaObject(uploadsDir: string, fileId: string): Promise<void> {
  const cfg = getS3Config();
  if (cfg) {
    try {
      const { url, headers } = signS3Request({
        cfg,
        method: 'DELETE',
        objectKey: `uploads/${fileId}`,
        payloadHash: sha256Hex(''),
      });
      await fetch(url, { method: 'DELETE', headers });
    } catch {
      // ignore cleanup failures
    }
    return;
  }

  const targetPath = path.resolve(uploadsDir, fileId);
  if (targetPath.startsWith(uploadsDir + path.sep) && fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore cleanup errors
    }
  }
}

export async function streamMediaObject(params: {
  uploadsDir: string;
  fileId: string;
  contentType: string;
  contentDisposition: string;
  rangeHeader?: string;
  res: Response;
}): Promise<boolean> {
  const { uploadsDir, fileId, contentType, contentDisposition, rangeHeader, res } = params;
  const cfg = getS3Config();

  if (cfg) {
    const { url, headers } = signS3Request({
      cfg,
      method: 'GET',
      objectKey: `uploads/${fileId}`,
      payloadHash: sha256Hex(''),
    });
    if (rangeHeader) {
      headers.Range = rangeHeader;
    }
    const upstream = await fetch(url, { method: 'GET', headers });
    if (!upstream.ok && upstream.status !== 206) {
      return false;
    }
    res.status(upstream.status);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Disposition', contentDisposition);
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const arrayBuf = await upstream.arrayBuffer();
    res.send(Buffer.from(arrayBuf));
    return true;
  }

  const resolvedPath = path.resolve(uploadsDir, fileId);
  if (!resolvedPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolvedPath)) {
    return false;
  }

  const stat = fs.statSync(resolvedPath);
  const totalSize = stat.size;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', contentDisposition);

  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
    const start = startStr ? Number.parseInt(startStr, 10) : 0;
    const end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
    if (
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 0 &&
      end < totalSize &&
      start <= end
    ) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(resolvedPath, { start, end }).pipe(res);
      return true;
    }
  }

  res.setHeader('Content-Length', String(totalSize));
  fs.createReadStream(resolvedPath).pipe(res);
  return true;
}
