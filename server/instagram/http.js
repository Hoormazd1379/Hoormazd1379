import { FeedError } from './errors.js';

// One GET with a time limit that also covers the body, a size limit and no redirects.
export async function get(url, { headers, timeoutMs = 20_000, maxBytes, signal }) {
  const limit = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, { headers, redirect: 'manual', signal: signal ? AbortSignal.any([limit, signal]) : limit });
    const parts = [];
    let size = 0;
    for await (const part of response.body ?? []) {
      size += part.length;
      if (size > maxBytes) throw new FeedError('too-large');
      parts.push(part);
    }
    return { status: response.status, headers: response.headers, body: Buffer.concat(parts, size) };
  } catch (error) {
    if (error instanceof FeedError) throw error;
    const reason = String(error?.cause?.code ?? error?.name ?? 'network');
    throw new FeedError('unreachable', reason.replace(/[^\w-]/g, '').slice(0, 40));
  }
}
