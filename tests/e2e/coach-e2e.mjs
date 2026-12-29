/**
 * End-to-end test for the prompt coach: real Chrome, real editor libraries, a fake chat page
 * and a fake coach server on this machine. Nothing is sent to any real site.
 *
 *   npm run build && npm run test:e2e:coach
 *   SHARD=1/3 npm run test:e2e:coach   (one of three independent parts)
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
/** SHARD=2/3 runs every third check, so several copies can run side by side. */
const [shard, shards] = (process.env.SHARD ?? '1/1').split('/').map(Number);
const profile = join(here, '.profile-coach', String(shard));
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
let turn = 0;
let reset = async () => {};
async function check(name, fn) {
  if (turn++ % shards !== shard - 1) return;
  await reset();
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

/** Reads the bubble inside its closed shadow root through the DevTools protocol. */
async function bubbleInfo(page) {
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
        const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; };
        const nudge = this.querySelector('.fx-nudge');
        const button = this.querySelector('.fx-action');
        return {
          state: nudge.dataset.state,
          design: this.querySelector('.tb-character').dataset.design,
          line: this.querySelector('.fx-line')?.textContent ?? '',
          bubble: rect(this.querySelector('.fx-bubble')),
          buddy: rect(this.querySelector('.fx-buddy')),
          button: button && { text: button.textContent, ...rect(button) },
        };
      }`,
    });
    return result.value;
  } finally {
    await cdp.detach();
  }
}
const inState = (page, state) =>
  waitFor(async () => {
    const b = await bubbleInfo(page);
    return b?.state === state ? b : null;
  }, `the ${state} state`);
const swapped = (page) => inState(page, 'swapped');
const gone = (page) => waitFor(async () => (await bubbleInfo(page)) === null, 'the bubble to go');
const sent = (page) => page.evaluate(() => window.sent);
const boxText = (page) =>
  page.$eval('[role="textbox"],[contenteditable="true"]', (e) => e.innerText);
/** Past the moment in which a quick second Enter is ignored. */
const settle = () => sleep(800);
async function press(page, label) {
  await sleep(300);
  const { button } = await bubbleInfo(page);
  assert(button?.text === label, `no "${label}" button`);
  await page.mouse.click((button.left + button.right) / 2, (button.top + button.bottom) / 2);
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
  async function pauseOne(host = 'chatgpt.com', scheme) {
    const page = await open(host, scheme);
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    return page;
  }
  const FLAGGED = 'Solve this equation: 3x + 5 = 20';
  // Each check starts from the same place, whichever ones ran before it.
  reset = async () => {
    answer = () => ({ body: AI });
    await setCoach({ enabled: true, useAI: true });
  };
  const deck = () =>
    ext.evaluate(async () => (await chrome.storage.local.get('recall')).recall ?? []);

  await check('a recall question is saved only once the message is sent', async () => {
    const page = await pauseOne();
    await swapped(page);
    await settle();
    assert((await deck()).length === 0, 'swapped but unsent: nothing saved');
    await page.keyboard.press('Enter');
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
      assert((await bubbleInfo(page)) === null, 'no bubble');
      assert(seen.length === before, 'nothing reached the coach server');
      await page.close();
    });

    await check(
      `${host}: a flagged message is swapped in the box, and Enter sends it`,
      async () => {
        const page = await pauseOne(host);
        const b = await swapped(page);
        assert(seen.at(-1).prompt === FLAGGED, `server got ${JSON.stringify(seen.at(-1))}`);
        assert(b.button.text === 'Undo', b.button.text);
        assert(squash(await boxText(page)) === squash(AI.rewrite), await boxText(page));
        await settle();
        assert((await sent(page)).length === 0, 'never sent on its own');
        await page.keyboard.press('Enter');
        await gone(page);
        const messages = await sent(page);
        assert(messages.length === 1, `sent ${messages.length}`);
        assert(squash(messages[0]) === squash(AI.rewrite), messages[0]);
        await page.close();
      },
    );

    await check(
      `${host}: Undo brings the original back, and it sends without a pause`,
      async () => {
        const page = await open(host);
        await page.keyboard.type(FLAGGED);
        await page.click('#send');
        await swapped(page);
        await press(page, 'Undo');
        await inState(page, 'undone');
        assert(squash(await boxText(page)) === FLAGGED, await boxText(page));
        assert((await sent(page)).length === 0, 'nothing sent yet');
        await settle();
        await page.click('#send');
        await gone(page);
        assert((await sent(page)).join('|') === FLAGGED, 'original sent once');
        await page.keyboard.type(FLAGGED);
        await page.keyboard.press('Enter');
        await swapped(page);
        assert((await sent(page)).length === 1, 'the next message is checked again');
        await page.close();
      },
    );

    await check(
      `${host}: the new version can be edited in the box and is not paused again`,
      async () => {
        const page = await pauseOne(host);
        await swapped(page);
        await page.keyboard.type(' Thanks!');
        assert((await swapped(page)).button.text === 'Undo', 'Undo stays');
        await settle();
        await page.keyboard.press('Enter');
        await sleep(400);
        const messages = await sent(page);
        assert(messages.length === 1, `sent ${messages.length}`);
        assert(squash(messages[0]) === `${squash(AI.rewrite)} Thanks!`, messages[0]);
        await page.close();
      },
    );
  }

  for (const design of ['dot', 'fairy-frog', 'walking-fish']) {
    await check(`${design}: stands on the message box beside the bubble`, async () => {
      await ext.evaluate(async (d) => {
        const { settings } = await chrome.storage.local.get('settings');
        const character = { ...settings.character, design: d };
        await chrome.storage.local.set({ settings: { ...settings, character } });
      }, design);
      const page = await pauseOne();
      await swapped(page);
      await sleep(700);
      const b = await bubbleInfo(page);
      const top = await page.$eval('form', (f) => f.getBoundingClientRect().top);
      assert(b.design === design, b.design);
      assert(b.buddy.right < b.bubble.left, 'side by side');
      assert(
        b.bubble.bottom <= top && top - b.buddy.bottom < 20 && b.buddy.bottom <= top + 1,
        JSON.stringify({ top, ...b }),
      );
      await page.screenshot({ path: join(shots, `coach-${design}.png`) });
      await page.close();
    });
  }

  await check('a quick or held Enter does not send the new version unread', async () => {
    const page = await pauseOne();
    await swapped(page);
    await page.keyboard.press('Enter');
    await sleep(100);
    assert((await sent(page)).length === 0, 'quick Enter ignored');
    await settle();
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await gone(page);
    assert((await sent(page)).length === 1, 'then sent once');
    await page.close();
  });

  await check('Esc or typing while it thinks cancels and keeps the message', async () => {
    answer = () => ({ body: AI, delay: 700 });
    const page = await pauseOne();
    await inState(page, 'thinking');
    await page.keyboard.press('Escape');
    await gone(page);
    await sleep(900);
    assert(squash(await boxText(page)) === FLAGGED, 'unchanged after Esc');
    await page.keyboard.press('Enter');
    await inState(page, 'thinking');
    await page.keyboard.type('!');
    await gone(page);
    await sleep(900);
    assert(squash(await boxText(page)) === `${FLAGGED}!`, 'unchanged after typing');
    assert((await sent(page)).length === 0, 'nothing sent');
    answer = () => ({ body: AI });
    await page.close();
  });

  await check('emptying the box after a swap means the next message is checked', async () => {
    const page = await pauseOne();
    await swapped(page);
    await page.keyboard.down('Meta');
    await page.keyboard.press('a', { commands: ['selectAll'] });
    await page.keyboard.up('Meta');
    await page.keyboard.press('Backspace');
    await gone(page);
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await swapped(page);
    assert((await sent(page)).length === 0, 'paused again');
    await page.close();
  });

  await check('a new message typed over the swap is checked, not waved through', async () => {
    const page = await pauseOne();
    await swapped(page);
    await page.keyboard.down('Meta');
    await page.keyboard.press('a', { commands: ['selectAll'] });
    await page.keyboard.up('Meta');
    await page.keyboard.type('Write my essay about rivers');
    await gone(page);
    await page.keyboard.press('Enter');
    await swapped(page);
    assert((await sent(page)).length === 0, 'paused');
    assert(seen.at(-1).prompt === 'Write my essay about rivers', seen.at(-1).prompt);
    await page.close();
  });

  await check('moving to another field while it thinks leaves both fields alone', async () => {
    answer = () => ({ body: AI, delay: 900 });
    const page = await pauseOne();
    await inState(page, 'thinking');
    await page.evaluate(() => {
      const search = document.createElement('input');
      search.id = 'search';
      document.body.prepend(search);
      search.focus();
    });
    await gone(page);
    assert(await page.evaluate(() => document.activeElement.id === 'search'), 'focus kept');
    assert(squash(await boxText(page)) === FLAGGED, 'message kept');
    assert((await sent(page)).length === 0, 'nothing sent');
    await page.close();
  });

  await check('Undo still brings the original back after an edit', async () => {
    const page = await pauseOne();
    await swapped(page);
    await page.keyboard.type(' x');
    await press(page, 'Undo');
    await inState(page, 'undone');
    assert(squash(await boxText(page)) === FLAGGED, await boxText(page));
    await page.close();
  });

  for (const host of ['chatgpt.com', 'claude.ai']) {
    await check(`${host}: Undo keeps single line breaks and bold words`, async () => {
      const page = await open(host);
      await page.keyboard.type(FLAGGED);
      await page.keyboard.down('Shift');
      await page.keyboard.press('Enter');
      await page.keyboard.up('Shift');
      await page.keyboard.type('It is due ');
      await page.evaluate(() => window.toggleBold());
      await page.keyboard.type('today');
      await page.evaluate(() => window.toggleBold());
      const html = () => page.$eval('[contenteditable="true"]', (e) => e.innerHTML);
      const before = await html();
      assert(before.includes('<br>') && before.includes('<strong>today'), before);
      await page.keyboard.press('Enter');
      await swapped(page);
      assert((await html()) !== before, 'swapped');
      await press(page, 'Undo');
      await inState(page, 'undone');
      assert((await html()) === before, await html());
      await page.close();
    });
  }

  await check('a site that refuses the swap keeps the message and offers a copy', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.evaluate(() => (window.locked = true));
    await page.keyboard.press('Enter');
    const b = await inState(page, 'notice');
    assert(b.button.text === 'Copy a better one', JSON.stringify(b));
    assert(squash(await boxText(page)) === FLAGGED, 'message kept');
    assert((await sent(page)).length === 0, 'nothing sent');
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
    assert((await bubbleInfo(page)) === null, 'no bubble during composition');
    await page.close();
  });

  await check('a slow answer shows a waiting state, then the built-in suggestion', async () => {
    answer = () => ({ body: AI, delay: 8000 });
    const page = await pauseOne();
    await inState(page, 'thinking');
    await swapped(page);
    const text = await boxText(page);
    assert(text.includes(FLAGGED) && text.includes('one hint at a time'), text);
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

  await check('AI rewrites off: built-in suggestion, nothing sent to the server', async () => {
    await setCoach({ enabled: true, useAI: false });
    const before = seen.length;
    const page = await pauseOne('chatgpt.com', 'dark');
    await swapped(page);
    assert((await boxText(page)).includes(FLAGGED), 'built-in');
    assert(seen.length === before, 'no request');
    await sleep(700);
    await page.screenshot({ path: join(shots, 'coach-dark.png') });
    await page.close();
  });

  await check('another conversation: its draft is left alone and checked afresh', async () => {
    const page = await pauseOne();
    await swapped(page);
    await page.evaluate(() => window.switchChat('Solve this problem: 2x = 8'));
    await gone(page);
    assert(squash(await boxText(page)) === 'Solve this problem: 2x = 8', 'draft untouched');
    await page.click('[role="textbox"]');
    await page.keyboard.press('Enter');
    await swapped(page);
    assert((await sent(page)).length === 0, 'paused on its own terms');
    await page.close();
  });

  await check('a Japanese message gets a Japanese line', async () => {
    const page = await open('chatgpt.com');
    await page.keyboard.type('この問題を解いて');
    await page.keyboard.press('Enter');
    const b = await swapped(page);
    assert(b.button.text === '元に戻す', b.button.text);
    await page.close();
  });

  await check('Emergency stop also pauses the coach, and Resume brings it back', async () => {
    const tell = (type) => ext.evaluate((t) => chrome.runtime.sendMessage({ type: t }), type);
    const page = await open('chatgpt.com');
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await swapped(page);
    await tell('EMERGENCY_STOP');
    await gone(page);
    await page.click('[role="textbox"]');
    await settle();
    await page.keyboard.press('Enter');
    await sleep(300);
    assert((await sent(page)).length === 1, 'sends normally while stopped');
    await tell('RESUME');
    await sleep(300);
    await page.keyboard.type(FLAGGED);
    await page.keyboard.press('Enter');
    await swapped(page);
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
