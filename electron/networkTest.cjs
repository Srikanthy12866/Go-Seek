const net = require('node:net');
const https = require('node:https');
const { isWindows, execFileAsync } = require('./platform.cjs');

const DEFAULT_TARGETS = [
  { label: 'Cloudflare DNS', host: '1.1.1.1', port: 443 },
  { label: 'Google DNS', host: '8.8.8.8', port: 443 },
];
const SAFE_HOST = /^[A-Za-z0-9.-]{1,253}$|^[0-9a-fA-F:]{2,39}$/;
const SPEED_HOST = 'speed.cloudflare.com';

/** Computes latency statistics; `null` entries are lost probes. */
function summarizeLatency(samples = []) {
  const ok = samples.filter((s) => Number.isFinite(s));
  const sent = samples.length;
  const lossPercent = sent ? Number((((sent - ok.length) / sent) * 100).toFixed(1)) : null;
  if (!ok.length) return { sent, received: 0, lossPercent, minMs: null, avgMs: null, maxMs: null, jitterMs: null };
  const diffs = ok.slice(1).map((v, i) => Math.abs(v - ok[i]));
  const r = (v) => Number(v.toFixed(2));
  return {
    sent,
    received: ok.length,
    lossPercent,
    minMs: r(Math.min(...ok)),
    avgMs: r(ok.reduce((a, b) => a + b, 0) / ok.length),
    maxMs: r(Math.max(...ok)),
    jitterMs: diffs.length ? r(diffs.reduce((a, b) => a + b, 0) / diffs.length) : 0,
  };
}

/** Parses per-reply times from Linux/macOS/Windows `ping` output. */
function parsePingOutput(text = '', count = 0) {
  const times = [...String(text).matchAll(/time[=<]\s*([\d.]+)\s*ms/gi)].map((m) => Number(m[1]));
  const samples = times.slice(0, count || times.length);
  while (count && samples.length < count) samples.push(null);
  return samples;
}

/** TCP connect round trip. A refused connection still proves the host answered (RST). */
function tcpProbe(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const socket = new net.Socket();
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    const elapsed = () => Number(process.hrtime.bigint() - start) / 1e6;
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(elapsed()));
    socket.once('timeout', () => finish(null));
    socket.once('error', (err) => finish(err && err.code === 'ECONNREFUSED' ? elapsed() : null));
    socket.connect(port, host);
  });
}

/**
 * Executes an OS `ping` probe against a host and parses per-reply round-trip times.
 * @param {string} host - Target hostname or IP address.
 * @param {number} count - Number of echo requests.
 * @param {number} timeoutMs - Per-probe timeout in milliseconds.
 * @returns {Promise<Array<number|null>|null>} Latency samples in ms, or `null` if `ping` is unavailable.
 */
async function icmpProbe(host, count, timeoutMs) {
  const args = isWindows
    ? ['-n', String(count), '-w', String(timeoutMs), host]
    : ['-c', String(count), '-W', String(Math.max(1, Math.round(timeoutMs / 1000))), '-i', '0.2', host];
  try {
    const { stdout } = await execFileAsync('ping', args, { timeout: count * (timeoutMs + 500) + 2000, windowsHide: true });
    return parsePingOutput(stdout, count);
  } catch (error) {
    if (error?.stdout) {
      const parsed = parsePingOutput(error.stdout, count);
      if (parsed.some(Number.isFinite) || /transmitted|sent/i.test(error.stdout)) return parsed;
    }
    return null; // ping unavailable or not permitted
  }
}

/**
 * Runs ICMP or TCP latency probes against configured targets (plus optional gateway) and summarizes statistics.
 * @param {object} [options={}] - Targets, probe count, timeout, method, gateway, and progress callback.
 * @returns {Promise<object>} Latency test report containing per-target statistics.
 */
async function runLatencyTest({ targets = DEFAULT_TARGETS, count = 10, timeoutMs = 2000, method = 'auto', gateway = null, onProgress = () => {} } = {}) {
  const list = [...targets];
  if (gateway && SAFE_HOST.test(gateway)) list.unshift({ label: 'Default gateway', host: gateway, port: 53 });
  const safeCount = Math.min(Math.max(Number(count) || 10, 1), 50);
  const results = [];

  for (const [index, target] of list.entries()) {
    if (!SAFE_HOST.test(String(target.host))) continue;
    onProgress({ phase: 'latency', target: target.label, index, total: list.length });
    let samples = null;
    let usedMethod = 'tcp';
    if (method === 'auto' || method === 'icmp') {
      samples = await icmpProbe(target.host, safeCount, timeoutMs);
      if (samples) usedMethod = 'icmp';
    }
    if (!samples) {
      samples = [];
      for (let i = 0; i < safeCount; i += 1) {
        samples.push(await tcpProbe(target.host, Number(target.port) || 443, timeoutMs));
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    results.push({ ...target, method: usedMethod, samples, ...summarizeLatency(samples) });
  }
  return { type: 'latency', t: Date.now(), results };
}

/**
 * Streams a download payload from the speed-test host to measure download throughput.
 * @param {number} bytes - Number of bytes to request.
 * @param {number} timeoutMs - Request timeout in milliseconds.
 * @param {Function} [onProgress] - Optional progress callback.
 * @returns {Promise<{ bytes?: number, seconds?: number, error?: string }>} Transfer result.
 */
function measureDownload(bytes, timeoutMs, onProgress) {
  return new Promise((resolve) => {
    const start = Date.now();
    let received = 0;
    const req = https.get({ host: SPEED_HOST, path: `/__down?bytes=${bytes}`, timeout: timeoutMs, headers: { 'User-Agent': 'GoSeek-Diagnostics' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); resolve({ error: `HTTP ${res.statusCode}` }); return; }
      res.on('data', (chunk) => {
        received += chunk.length;
        onProgress?.({ phase: 'download', bytes: received, total: bytes });
        if (Date.now() - start > timeoutMs) req.destroy();
      });
      res.on('end', () => resolve({ bytes: received, seconds: (Date.now() - start) / 1000 }));
      res.on('close', () => resolve({ bytes: received, seconds: (Date.now() - start) / 1000 }));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', (error) => resolve(received ? { bytes: received, seconds: (Date.now() - start) / 1000 } : { error: error.message }));
  });
}

/**
 * Streams an upload payload to the speed-test host to measure upload throughput.
 * @param {number} bytes - Number of bytes to upload.
 * @param {number} timeoutMs - Request timeout in milliseconds.
 * @param {Function} [onProgress] - Optional progress callback.
 * @returns {Promise<{ bytes?: number, seconds?: number, error?: string }>} Transfer result.
 */
function measureUpload(bytes, timeoutMs, onProgress) {
  return new Promise((resolve) => {
    const payload = Buffer.alloc(bytes, 0x61);
    const start = Date.now();
    const req = https.request({ host: SPEED_HOST, path: '/__up', method: 'POST', timeout: timeoutMs, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes, 'User-Agent': 'GoSeek-Diagnostics' } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode < 400 ? { bytes, seconds: (Date.now() - start) / 1000 } : { error: `HTTP ${res.statusCode}` }));
    });
    req.on('timeout', () => req.destroy(new Error('Upload timed out')));
    req.on('error', (error) => resolve({ error: error.message }));
    const chunk = 256 * 1024;
    let offset = 0;
    const writeMore = () => {
      while (offset < bytes) {
        const end = Math.min(offset + chunk, bytes);
        const ok = req.write(payload.subarray(offset, end));
        offset = end;
        onProgress?.({ phase: 'upload', bytes: offset, total: bytes });
        if (!ok) { req.once('drain', writeMore); return; }
      }
      req.end();
    };
    writeMore();
  });
}

/** Converts a byte-transfer timing result into megabits per second (Mbps). */
const toMbps = (r) => (r && r.bytes && r.seconds > 0 ? Number(((r.bytes * 8) / r.seconds / 1e6).toFixed(2)) : null);

/** Throughput test against Cloudflare's public speed-test endpoints. Runs only on demand. */
async function runSpeedTest({ downloadBytes = 25e6, uploadBytes = 10e6, timeoutMs = 20000, onProgress = () => {} } = {}) {
  const idle = [];
  for (let i = 0; i < 5; i += 1) idle.push(await tcpProbe(SPEED_HOST, 443, 3000));
  const down = await measureDownload(Math.min(downloadBytes, 100e6), timeoutMs, onProgress);
  const up = await measureUpload(Math.min(uploadBytes, 50e6), timeoutMs, onProgress);
  return {
    type: 'speed',
    t: Date.now(),
    server: SPEED_HOST,
    idleLatency: summarizeLatency(idle),
    downloadMbps: toMbps(down),
    uploadMbps: toMbps(up),
    downloadBytes: down.bytes || 0,
    uploadBytes: up.bytes || 0,
    errors: [down.error && `Download: ${down.error}`, up.error && `Upload: ${up.error}`].filter(Boolean),
  };
}

module.exports = { runLatencyTest, runSpeedTest, summarizeLatency, parsePingOutput, tcpProbe, DEFAULT_TARGETS };
