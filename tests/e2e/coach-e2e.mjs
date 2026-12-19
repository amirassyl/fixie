/**
 * End-to-end test for the prompt coach: real Chrome, real editor libraries, a fake chat page
 * and a fake coach server on this machine. Nothing is sent to any real site.
 *
 *   npm run build && npm run test:e2e:coach
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const dist = join(root, 'dist');
const profile = join(here, '.profile-coach');
const shots = join(root, 'docs', 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Chat fixture</title><style>
body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1b1b1b;background:#fff}
#log{max-width:720px;margin:40px auto}#log p{white-space:pre-wrap;margin:0 0 12px auto;width:fit-content;max-width:75%;background:#f1f1f1;border-radius:18px;padding:10px 16px}
form{position:fixed;bottom:28px;left:50%;translate:-50% 0;width:min(720px,90vw);box-sizing:border-box;display:flex;gap:8px;align-items:end;border:1px solid #ddd;border-radius:26px;padding:12px 14px;box-shadow:0 2px 12px #0001}
form>:first-child{flex:1;min-width:0;max-height:200px;overflow:auto}form [contenteditable]{outline:0;white-space:pre-wrap}form p{margin:0}
#send{border:0;border-radius:99px;background:#111;color:#fff;padding:8px 14px}#send:disabled{opacity:.3}.ql-clipboard{position:absolute;left:-9999px}
</style></head><body><div id="log"></div><form><button id="send">Send</button></form><script>__BUNDLE__</script></body></html>`;

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`  ✓ ${name}`);
  } catch (error) {
    results.push(false);
    console.log(`  ✗ ${name}\n      ${error.stack?.split('\n').slice(0, 4).join('\n      ')}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const squash = (s) => s.replace(/\s+/g, ' ').trim();
async function waitFor(fn, message, timeout = 9000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn().catch(() => null);
    if (value) return value;
    await sleep(60);
  }
  throw new Error(`Timed out waiting for ${message}`);
}

/** Reads the card inside its closed shadow root through the DevTools protocol. */
async function cardInfo(page) {
  const cdp = await page.createCDPSession();
  try {
    const { root: doc } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    let host = null;
    const walk = (n) => {
      if (n.nodeName === 'FIXIE-COACH') host = n;
      for (const c of n.children ?? []) walk(c);
    };
    walk(doc);
    if (!host) return null;
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: host.shadowRoots[0].nodeId });
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      returnByValue: true,
      functionDeclaration: `function () {
        const card = this.querySelector('.fx-card');
        const box = card.getBoundingClientRect();
        return {
          state: card.dataset.state,
          reason: this.querySelector('.fx-reason').textContent,
          text: this.querySelector('.fx-text').value,
          source: this.querySelector('.fx-source').textContent,
          focused: this.activeElement?.textContent ?? '',
          box: { top: box.top, bottom: box.bottom },
          buttons: [...this.querySelectorAll('button')].filter((b) => b.offsetWidth).map((b) => {
            const r = b.getBoundingClientRect();
            return { text: b.textContent, x: r.x + r.width / 2, y: r.y + r.height / 2 };
          }),
          field: (() => { const r = this.querySelector('.fx-text').getBoundingClientRect(); return { x: r.x + 40, y: r.y + 20 }; })(),
        };
      }`,
    });
    return result.value;
  } finally {
    await cdp.detach();
  }
}
const ready = (page) =>
  waitFor(async () => {
    const c = await cardInfo(page);
    return c?.state === 'ready' ? c : null;
  }, 'the suggestion');
const gone = (page) => waitFor(async () => (await cardInfo(page)) === null, 'the card to close');
const sent = (page) => page.evaluate(() => window.sent);
async function press(page, label) {
  // Let the entrance finish so the button is where it will stay.
  await sleep(300);
  const card = await cardInfo(page);
  const b = card.buttons.find((x) => x.text === label);
  assert(b, `no "${label}" button`);
  await page.mouse.click(b.x, b.y);
}

async function main() {
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(shots, { recursive: true });
  const bundle = await build({
    entryPoints: [join(here, 'chat-fixture.mjs')],
    bundle: true,
    write: false,
    format: 'iife',
  });
  const html = HTML.replace('__BUNDLE__', () =>
    bundle.outputFiles[0].text.replaceAll('</script', '<\\/script'),
  );

  // Fake coach server: `answer` decides each reply.
  const seen = [];
  const AI = {
    offloading: true,
    reason: 'You will remember this one if you take the first step.',
    rewrite:
      "I'm solving 3x + 5 = 20.\n\nPlease don't give me the answer. Ask what I'd try first, then give me one hint at a time.",
    recallQuestion: 'How do you undo an addition in an equation?',
    recallAnswer: 'Subtract the same number from both sides.',
  };
  let answer = () => ({ body: AI });
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') return res.end();
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      seen.push(JSON.parse(body));
      const { status = 200, delay = 0, body: out } = answer();
      await sleep(delay);
      res.statusCode = status;
      res.end(JSON.stringify(out ?? {}));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${server.address().port}/`;

  const executablePath =
    process.env.CHROME_PATH ??
    execFileSync(
      'npx',
      [
        '-y',
        '@puppeteer/browsers@2.6.1',
        'install',
        'chrome@stable',
        '--path',
        join(root, '.cache', 'chrome'),
      ],
      { encoding: 'utf8' },
    )
      .trim()
      .split('\n')
      .pop()
      .replace(/^\S+ /, '');
  const browser = await puppeteer.launch({
    executablePath,
    headless: !process.env.HEADFUL,
    userDataDir: profile,
    defaultViewport: { width: 1180, height: 760 },
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      '--no-first-run',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
    ],
  });
  const worker = await browser.waitForTarget((t) => t.url().endsWith('/service-worker.js'));
  const ext = await browser.newPage();
  await ext.goto(`chrome-extension://${new URL(worker.url()).host}/options/index.html`);
  const store = (value) => ext.evaluate((v) => chrome.storage.local.set(v), value);
  const setCoach = (coach) =>
    ext.evaluate(async (c) => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, coach: c } });
    }, coach);
  await waitFor(
    () => ext.evaluate(async () => Boolean((await chrome.storage.local.get('settings')).settings)),
    'saved settings',
  );
  await store({ coachEndpoint: endpoint });

  async function open(host, scheme = 'light') {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await page.setRequestInterception(true);
    page.on('request', (req) =>
      req.isNavigationRequest()
        ? req.respond({ status: 200, contentType: 'text/html', body: html })
        : req.url().startsWith('data:')
          ? req.continue()
          : req.respond({ status: 204, body: '' }),
    );
    await page.goto(`https://${host}/`, { waitUntil: 'load' });
    await page.bringToFront();
    await page.click('[contenteditable="true"]');
    return page;
  }
  const FLAGGED = 'Solve this equation: 3x + 5 = 20';
  const deck = () =>
    ext.evaluate(async () => (await chrome.storage.local.get('recall')).recall ?? []);

  await check('a recall question is saved only once the message is sent', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await ready(page);
    await page.keyboard.press('Escape');
    await gone(page);
    assert((await deck()).length === 0, 'cancelled: nothing saved');
    await page.keyboard.press('Enter');
    await ready(page);
    await press(page, 'Use this');
    await gone(page);
    const [item, ...rest] = await waitFor(async () => {
      const d = await deck();
      return d.length ? d : null;
    }, 'the saved question');
    assert(rest.length === 0 && item.question === AI.recallQuestion, JSON.stringify(item));
    assert(item.answer === AI.recallAnswer, item.answer);
    await page.close();
  });

  for (const host of ['chatgpt.com', 'claude.ai', 'gemini.google.com']) {
    await check(`${host}: a normal message sends straight away and goes nowhere else`, async () => {
      const page = await open(host);
      const before = seen.length;
      await page.keyboard.type('Why does ice float?');
      await page.keyboard.press('Enter');
      await sleep(150);
      assert((await sent(page)).join('|') === 'Why does ice float?', 'sent once');
      assert((await cardInfo(page)) === null, 'no card');
      assert(seen.length === before, 'nothing reached the coach server');
      await page.close();
    });

    await check(
      `${host}: a flagged message is held, and "Use this" sends the rewrite once`,
      async () => {
        const page = await open(host);
        await page.keyboard.type(FLAGGED);
        await page.keyboard.press('Enter');
        const card = await ready(page);
        assert((await sent(page)).length === 0, 'nothing sent while held');
        assert(card.source === 'Written with OpenAI', card.source);
        assert(seen.at(-1).prompt === FLAGGED, `server got ${JSON.stringify(seen.at(-1))}`);
        if (host === 'chatgpt.com') {
          await sleep(700);
          await page.screenshot({ path: join(shots, 'coach-card.png') });
        }
        await press(page, 'Use this');
        await gone(page);
        await sleep(400);
        const messages = await sent(page);
        assert(messages.length === 1, `sent ${messages.length}`);
        assert(squash(messages[0]) === squash(AI.rewrite), messages[0]);
        await page.close();
      },
    );

    await check(`${host}: "Send mine anyway" sends the original once`, async () => {
      const page = await open(host);
      await page.keyboard.type(FLAGGED);
      await page.click('#send');
      await ready(page);
      await press(page, 'Send mine anyway');
      await gone(page);
      await sleep(300);
      const messages = await sent(page);
      assert(messages.length === 1 && messages[0] === FLAGGED, JSON.stringify(messages));
      await page.close();
    });
  }

  await check('the suggestion can be edited without the page stealing the typing', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await ready(page);
    await sleep(300);
    const { field } = await cardInfo(page);
    await page.mouse.click(field.x, field.y);
    await page.keyboard.down('Meta');
    await page.keyboard.press('a', { commands: ['selectAll'] });
    await page.keyboard.up('Meta');
    await page.keyboard.type('My own version, with hints');
    assert((await cardInfo(page)).text === 'My own version, with hints', 'typed into the card');
    await press(page, 'Use this');
    await gone(page);
    await sleep(300);
    assert((await sent(page)).join('|') === 'My own version, with hints', 'edited text sent');
    await page.close();
  });

  await check('Enter accepts the suggestion; Esc goes back to the message unsent', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    assert((await ready(page)).focused === 'Use this', 'main button focused');
    await page.keyboard.press('Escape');
    await gone(page);
    assert((await sent(page)).length === 0, 'nothing sent');
    await page.keyboard.type('!');
    const text = await page.$eval('[role="textbox"]', (e) => e.innerText.trim());
    assert(text.includes('!') && text.length === FLAGGED.length + 1, `still editing: ${text}`);
    await page.keyboard.press('Enter');
    await ready(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await sleep(250);
    assert((await sent(page)).length === 0, 'a quick double Enter must not send');
    await sleep(700);
    await page.keyboard.press('Enter');
    await gone(page);
    await sleep(300);
    assert((await sent(page)).length === 1, 'sent once');
    await page.close();
  });

  await check('Enter that confirms Japanese text is left alone', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type('この問題を解いて');
    const cdp = await page.createCDPSession();
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 229,
    });
    await sleep(300);
    assert((await cardInfo(page)) === null, 'no card during composition');
    await page.close();
  });

  await check('a slow answer shows a waiting state, then the built-in suggestion', async () => {
    answer = () => ({ body: AI, delay: 8000 });
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    const waiting = await waitFor(() => cardInfo(page), 'card');
    assert(waiting.state === 'loading', waiting.state);
    const card = await ready(page);
    assert(card.source === 'Built-in suggestion', card.source);
    assert(card.text.includes(FLAGGED), 'keeps the problem');
    await press(page, 'Use this');
    await gone(page);
    await sleep(300);
    assert(squash((await sent(page))[0]) === squash(card.text), 'built-in version sent');
    await page.close();
  });

  await check('if the AI says the prompt is fine, it is sent as written', async () => {
    answer = () => ({ body: { offloading: false, reason: '', rewrite: '' } });
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await waitFor(async () => (await sent(page)).length === 1, 'the message');
    await gone(page);
    assert((await sent(page))[0] === FLAGGED, 'unchanged');
    await page.close();
  });

  await check(
    'AI rewrites off: built-in suggestion and nothing is sent to the server',
    async () => {
      await setCoach({ enabled: true, useAI: false });
      const before = seen.length;
      const page = await open('chatgpt.com', 'dark');
      await page.keyboard.type(FLAGGED);
      await page.keyboard.press('Enter');
      assert((await ready(page)).source === 'Built-in suggestion', 'built-in');
      assert(seen.length === before, 'no request');
      await sleep(700);
      await page.screenshot({ path: join(shots, 'coach-card-dark.png') });
      await page.close();
    },
  );

  await check('another conversation: "Use this" leaves its draft alone', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await ready(page);
    await page.evaluate(() => window.switchChat('a draft in another chat'));
    await press(page, 'Use this');
    await gone(page);
    await sleep(300);
    assert((await sent(page)).length === 0, 'nothing sent');
    const text = await page.$eval('[role="textbox"]', (e) => e.innerText.trim());
    assert(text === 'a draft in another chat', text);
    await page.close();
  });

  await check('Esc while Send is unavailable really cancels', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await ready(page);
    await sleep(300);
    await page.evaluate(() => (document.querySelector('#send').disabled = true));
    await press(page, 'Send mine anyway');
    await page.keyboard.press('Escape');
    await page.evaluate(() => (document.querySelector('#send').disabled = false));
    await sleep(1300);
    assert((await sent(page)).length === 0, 'nothing sent');
    await page.close();
  });

  await check('Emergency stop also pauses the coach, and Resume brings it back', async () => {
    const tell = (type) => ext.evaluate((t) => chrome.runtime.sendMessage({ type: t }), type);
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await ready(page);
    await tell('EMERGENCY_STOP');
    await gone(page);
    await page.click('[role="textbox"]');
    await page.keyboard.press('Enter');
    await sleep(300);
    assert((await sent(page)).length === 1, 'sends normally while stopped');
    await tell('RESUME');
    await sleep(300);
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await ready(page);
    await page.close();
  });

  await check('coach off: flagged messages send normally', async () => {
    await setCoach({ enabled: false, useAI: true });
    const page = await open('chatgpt.com');
    await sleep(200);
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await sleep(200);
    assert((await sent(page)).length === 1, 'sent');
    await page.close();
  });

  await browser.close();
  server.closeAllConnections();
  server.close();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} coach checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
