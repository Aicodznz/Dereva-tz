import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

const PRIVATE_HOSTNAME_RE = /^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Cloud metadata / link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = String(ip || '').trim().toLowerCase();
  if (!clean) return true;
  if (net.isIPv4(clean)) return isPrivateOrReservedIpv4(clean);
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
    }
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('ff')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validateSafeImageProxyUrl(rawUrl: string): Promise<{ ok: boolean; parsed?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Unsupported URL protocol' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Credentials in URL are not allowed' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_HOSTNAME_RE.test(host)) {
    return { ok: false, reason: 'Restricted hostname' };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, reason: 'Restricted IP target' };
    }
    return { ok: true, parsed };
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved || resolved.length === 0) {
      return { ok: false, reason: 'Unable to resolve host' };
    }
    for (const entry of resolved) {
      if (isPrivateOrReservedIp(entry.address)) {
        return { ok: false, reason: 'Resolved IP is restricted' };
      }
    }
  } catch {
    return { ok: false, reason: 'DNS lookup failed' };
  }

  return { ok: true, parsed };
}

export async function fetchGuardedImageBuffer(rawUrl: string): Promise<{
  ok: boolean;
  status: number;
  contentType?: string;
  buffer?: Buffer;
  error?: string;
}> {
  const check = await validateSafeImageProxyUrl(rawUrl);
  if (!check.ok || !check.parsed) {
    return { ok: false, status: 400, error: check.reason || 'Disallowed image URL' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(check.parsed.toString(), {
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'PapoHapoImageProxy/1.0',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      return { ok: false, status: 400, error: 'Redirects are blocked by image proxy' };
    }
    if (!response.ok) {
      return { ok: false, status: 502, error: `Upstream returned ${response.status}` };
    }

    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return { ok: false, status: 415, error: 'Upstream response is not an image' };
    }
    if (contentType.includes('svg')) {
      return { ok: false, status: 415, error: 'SVG images are not permitted through proxy' };
    }

    const contentLength = Number(response.headers.get('content-length') || 0);
    const MAX_BYTES = 5 * 1024 * 1024;
    if (contentLength > MAX_BYTES) {
      return { ok: false, status: 413, error: 'Image exceeds 5MB limit' };
    }

    const arrayBuffer = await response.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    if (buf.length === 0 || buf.length > MAX_BYTES) {
      return { ok: false, status: 413, error: 'Invalid or oversized image payload' };
    }

    // Tag ETag cleanly for downstream caching
    crypto.createHash('sha256').update(buf).digest('hex');

    return {
      ok: true,
      status: 200,
      contentType: contentType.split(';')[0] || 'image/png',
      buffer: buf,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      error: 'Error proxying image',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
