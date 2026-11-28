/* 对运行中的 pudone-photo-organizer.exe（WebView2 远程调试端口）执行页面内表达式。
 * 用法: node cdp-eval.js <port> "<js 表达式>"
 * 依赖 Node 22+ 内置 WebSocket / fetch。返回 JSON 字符串化的求值结果。 */
const port = process.argv[2] || 9223;
const expr = process.argv[3];
if (!expr) { console.error('usage: node cdp-eval.js <port> "<expression>"'); process.exit(2); }

async function main() {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = list.find((t) => t.type === 'page') || list[0];
  if (!page || !page.webSocketDebuggerUrl) {
    console.error('no debuggable page target; targets:', JSON.stringify(list.map((t) => t.url)));
    process.exit(3);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('cdp timeout')), 20000);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id === 1) {
        clearTimeout(timer);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.onerror = (e) => { clearTimeout(timer); reject(new Error('ws error ' + e.message)); };
  });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = (e) => rej(new Error('ws open failed')); });
  ws.send(JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression: expr, returnByValue: true, awaitPromise: true }
  }));
  const result = await done;
  if (result.exceptionDetails) {
    console.error('EXCEPTION:', JSON.stringify(result.exceptionDetails, null, 1).slice(0, 2000));
    process.exit(4);
  }
  console.log(JSON.stringify(result.result && result.result.value));
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('ERR:', e.message); process.exit(1); });
