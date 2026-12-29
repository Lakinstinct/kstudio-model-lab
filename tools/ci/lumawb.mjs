// Drives a headless Edge on the runner through CDP and waits for the page's self-test
// banner. No dependencies: Node's global WebSocket does the transport.
const base = process.env.CDP || 'http://127.0.0.1:9222';
const url = process.env.PAGE || 'http://127.0.0.1:8123/desktop.html?selftest=1&model=lumawb';
const limitMs = Number(process.env.LIMIT_MS || 240000);

async function json(path) {
  const r = await fetch(base + path);
  return r.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let target = null;
  for (let i = 0; i < 40 && !target; i++) {
    try {
      const list = await json('/json/list');
      target = list.find((t) => t.type === 'page');
    } catch { await sleep(500); }
  }
  if (!target) throw new Error('no page target on the debugging port');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const myId = ++id;
      pending.set(myId, res);
      ws.send(JSON.stringify({ id: myId, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });

  const started = Date.now();
  let banner = '';
  let title = '';
  while (Date.now() - started < limitMs) {
    await sleep(2000);
    const r = await send('Runtime.evaluate', {
      expression: `({b: (document.querySelector('#selftest')||{}).textContent || '', t: document.title, log: (window.__kslLogTail||'')})`,
      returnByValue: true,
    });
    const v = (r.result && r.result.result && r.result.result.value) || {};
    banner = v.b || '';
    title = v.t || '';
    if (/SELFTEST (OK|FAILED)/.test(banner)) break;
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(JSON.stringify({ banner, title, seconds }, null, 1));
  if (!/^SELFTEST OK/.test(banner)) {
    // the in-page log says which sizes were tried and why each was refused
    const logs = await send('Runtime.evaluate', {
      expression: `Array.from(document.querySelectorAll('#loglines li')).map((x) => x.textContent).slice(-30).join('\\n')`,
      returnByValue: true,
    });
    const tail = (logs.result && logs.result.result && logs.result.result.value) || '';
    console.log('--- page log tail ---');
    console.log(tail);
  }
  ws.close();
  if (/^SELFTEST OK/.test(banner)) process.exit(0);
  console.log('LumaWB did not report SELFTEST OK');
  process.exit(1);
}

main().catch((e) => { console.error(String(e && e.stack || e)); process.exit(2); });
