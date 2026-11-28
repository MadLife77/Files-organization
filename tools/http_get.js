/*
 * http_get.js — 上游抓取用的最小 HTTP 客户端
 * ---------------------------------------------------------------------------
 * 为什么不用全局 fetch：
 *   实践中 Node 内置 fetch（undici）对本项目目标站的连接会以
 *   "Connect Timeout Error" 失败，而 node:https 能正常拿到响应。原因通常是
 *   双栈地址选择（先试 IPv6）与较短的默认连接超时。为了不让「联网重建」这条
 *   路径在能上网的机器上假失败，这里用 node:https 并显式优先 IPv4、带重试。
 *
 * 只做 GET，只接受 200，返回 Buffer。
 */
'use strict';
const https = require('https');
const http = require('http');
const { URL } = require('url');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function once(url, { timeout = 30000, family = 4 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.get(
      u,
      {
        timeout,
        family, // 4 = 强制 IPv4，避免双栈下先试 IPv6 造成的连接超时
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

/**
 * GET 一个 URL，返回 Buffer。默认重试 4 次。
 * @param {string} url
 * @param {{tries?:number, timeout?:number, log?:(m:string)=>void}} [opts]
 */
async function httpGet(url, opts = {}) {
  const { tries = 4, timeout = 30000, log } = opts;
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    for (const family of [4, 0]) { // 先 IPv4；失败再让系统自选
      try {
        return await once(url, { timeout, family });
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

module.exports = { httpGet, UA };
