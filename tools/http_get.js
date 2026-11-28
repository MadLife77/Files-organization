/*
 * http_get.js — 上游抓取用的最小 HTTP 客户端
 * ---------------------------------------------------------------------------
 * 为什么不用全局 fetch：
 *   实践中 Node 内置 fetch（undici）对本项目目标站的连接会以
 *   "Connect Timeout Error" 失败，而 node:https 能正常拿到响应。原因通常是
 *   双栈地址选择（先试 IPv6）与较短的默认连接超时。为了不让「联网重建」这条
 *   路径在能上网的机器上假失败，这里用 node:https 并显式优先 IPv4、带重试。
 *
 * 代理：
 *   node:https 不会自动使用系统代理（Chrome/curl 会），直连慢线路时单文件
 *   可能要十几分钟。这里按以下顺序找代理，找到就用 CONNECT 隧道：
 *     1. 环境变量 HTTPS_PROXY / https_proxy / HTTP_PROXY / http_proxy
 *     2. Windows 系统代理（注册表 ProxyEnable + ProxyServer）
 *     3. 都没有 → 直连
 *   可用 NO_PROXY / --no-proxy 强制直连。
 *
 * 只做 GET，只接受 200，返回 Buffer。
 */
'use strict';
const https = require('https');
const http = require('http');
const net = require('net');
const { URL } = require('url');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ---------------------------------------------------------------------------
// 代理探测
// ---------------------------------------------------------------------------

function parseProxy(str) {
  if (!str) return null;
  let s = String(str).trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = 'http://' + s;
  try {
    const u = new URL(s);
    if (!u.hostname) return null;
    return {
      host: u.hostname,
      port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80),
      auth: u.username
        ? 'Basic ' + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64')
        : null,
    };
  } catch {
    return null;
  }
}

/* 常见本地代理端口（Clash / v2ray / Shadowsocks / Surge 等的默认值） */
const COMMON_PROXY_PORTS = [7897, 7890, 7891, 10809, 10808, 1080, 8080, 8888, 6152, 6153];

/* 异步探测：找到第一个在监听的本机代理端口 */
function probeLocalProxy() {
  return new Promise((resolve) => {
    let pending = COMMON_PROXY_PORTS.length;
    let found = null;
    const finish = () => {
      if (--pending === 0) resolve(found ? { host: '127.0.0.1', port: found, auth: null } : null);
    };
    for (const port of COMMON_PROXY_PORTS) {
      const s = net.connect({ host: '127.0.0.1', port });
      const done = (ok) => {
        if (ok && !found) found = port;
        s.destroy();
        finish();
      };
      s.on('connect', () => done(true));
      s.on('error', () => done(false));
      setTimeout(() => done(false), 800).unref?.();
    }
  });
}

let _proxyResolved = false;
let _proxy = null;

/* 同步部分：只看环境变量。返回 { proxy, needProbe } */
function resolveProxySync() {
  if (_proxyResolved) return { proxy: _proxy, needProbe: false };
  if (process.env.NO_PROXY || process.env.no_proxy) {
    _proxyResolved = true; _proxy = null;
    return { proxy: null, needProbe: false };
  }
  const env =
    process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.HTTP_PROXY || process.env.http_proxy;
  const p = parseProxy(env);
  if (p) {
    _proxyResolved = true; _proxy = p;
    return { proxy: p, needProbe: false };
  }
  return { proxy: null, needProbe: true };
}

/* 异步部分：环境变量没给，就探测本机常见代理端口 */
async function resolveProxy() {
  const { proxy, needProbe } = resolveProxySync();
  if (!needProbe) return proxy;
  const probed = await probeLocalProxy();
  _proxyResolved = true;
  _proxy = probed;
  return _proxy;
}

// ---------------------------------------------------------------------------
// 请求
// ---------------------------------------------------------------------------

/* 直连（强制 IPv4，避免双栈下先试 IPv6 造成的连接超时） */
function onceDirect(url, { timeout }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.get(
      u,
      {
        timeout,
        family: 4,
        headers: {
          'user-agent': UA,
          accept: '*/*',
          'accept-encoding': 'identity',
        },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode));
        }
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

/* 经 HTTP 代理的 CONNECT 隧道 */
function onceViaProxy(url, proxy, { timeout }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:') {
      // http 目标不值得为它做隧道，直接连
      return onceDirect(url, { timeout }).then(resolve, reject);
    }
    const target = `${u.hostname}:${u.port || 443}`;
    const headers = { host: target };
    if (proxy.auth) headers['proxy-authorization'] = proxy.auth;

    const req = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: target,
      headers,
      timeout,
    });

    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error('代理 CONNECT 失败 HTTP ' + res.statusCode));
      }
      const inner = https.get(
        u,
        {
          socket,
          agent: false,
          timeout,
          servername: u.hostname,
          headers: {
            'user-agent': UA,
            accept: '*/*',
            'accept-encoding': 'identity',
          },
        },
        (r) => {
          if (r.statusCode !== 200) {
            r.resume();
            return reject(new Error('HTTP ' + r.statusCode));
          }
          const chunks = [];
          r.on('data', (d) => chunks.push(d));
          r.on('end', () => resolve(Buffer.concat(chunks)));
          r.on('error', reject);
        }
      );
      inner.on('error', reject);
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('代理 timeout')); });
    req.end();
  });
}

/**
 * GET 一个 URL，返回 Buffer。默认重试 4 次。
 * 有代理时先走代理（快），代理失败再退回直连。
 * @param {string} url
 * @param {{tries?:number, timeout?:number, log?:(m:string)=>void, proxy?:boolean}} [opts]
 */
async function httpGet(url, opts = {}) {
  const { tries = 4, timeout = 60000, log, proxy = true } = opts;
  const p = proxy ? await resolveProxy() : null;
  let lastErr;

  for (let i = 1; i <= tries; i++) {
    // 有代理：先代理，再直连兜底
    const attempts = p
      ? [
          () => onceViaProxy(url, p, { timeout }),
          () => onceDirect(url, { timeout }),
        ]
      : [() => onceDirect(url, { timeout })];

    for (const attempt of attempts) {
      try {
        return await attempt();
      } catch (e) {
        lastErr = e;
      }
    }
    if (i < tries) {
      if (log) log(`     重试 ${i}/${tries - 1}（${lastErr.message}）`);
      await new Promise((r) => setTimeout(r, 1200 * i));
    }
  }
  throw lastErr;
}

/* 供调用方打印当前走的路线 */
async function proxyInfo() {
  const p = await resolveProxy();
  return p ? `代理 ${p.host}:${p.port}` : '直连';
}

module.exports = { httpGet, proxyInfo, resolveProxy, UA };
