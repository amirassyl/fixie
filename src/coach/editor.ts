/** Reads, replaces and sends the message in a chat site's own editor. */
import type { ChatSite } from './chat-sites';

type Editor = HTMLElement;

export const normalize = (text: string) => text.replace(/[\s\u200b\ufeff]+/g, ' ').trim();

function first<T extends HTMLElement>(
  within: ParentNode,
  selectors: readonly string[],
  accept: (el: T) => boolean = () => true,
): T | null {
  for (const selector of selectors) {
    for (const el of within.querySelectorAll<T>(selector)) {
      // Sites keep hidden fallbacks around; only a rendered one counts.
      if (el.getClientRects().length > 0 && accept(el)) return el;
    }
  }
  return null;
}

/** While a reply is streaming, sites can turn the same button into Stop. */
const isSend = (button: HTMLButtonElement) =>
  !/stop|停止/i.test(`${button.dataset.testid ?? ''} ${button.getAttribute('aria-label') ?? ''}`);

export const findEditor = (doc: Document, site: ChatSite): Editor | null => first(doc, site.editor);
export function findSend(doc: Document, site: ChatSite): HTMLButtonElement | null {
  const form = findEditor(doc, site)?.closest('form');
  return (
    first(form ?? doc, site.send, isSend) ??
    (form ? first(form, ['button[type="submit"]'], isSend) : null)
  );
}

export function readEditor(editor: Editor): string {
  return (editor instanceof HTMLTextAreaElement ? editor.value : editor.innerText).trim();
}

const nextFrames = () =>
  new Promise<void>((resolve) => {
    // Timer fallback: animation frames stop in a background tab.
    const timer = setTimeout(resolve, 120);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });

function selectAll(editor: Editor): void {
  editor.focus();
  if (editor instanceof HTMLTextAreaElement) editor.select();
  else editor.ownerDocument.getSelection()?.selectAllChildren(editor);
}

/** True when the person has moved on to another field, such as the site's search. */
export function typingElsewhere(editor: Editor): boolean {
  const focused = editor.ownerDocument.activeElement;
  return (
    focused instanceof HTMLElement &&
    !editor.contains(focused) &&
    (focused.isContentEditable || focused.matches('input, textarea, select'))
  );
}

/**
 * Replaces the message through the editor's own input handling, so the site's state
 * stays in step with what is on screen. Returns whether the new text really landed.
 * `html` is the box's own earlier content, to bring back its line breaks and formatting.
 * Stops without touching anything if the page moves on to something else meanwhile.
 */
export async function replaceText(editor: Editor, text: string, html?: string): Promise<boolean> {
  const doc = editor.ownerDocument;
  const page = doc.location.href;
  const original = readEditor(editor);
  const holds = (value: string) => normalize(readEditor(editor)) === normalize(value);
  const samePlace = () => editor.isConnected && doc.location.href === page;
  const select = async () => {
    selectAll(editor);
    await nextFrames();
    return samePlace() && editor.contains(doc.activeElement);
  };

  // Rich editors handle pasted line breaks properly, so try a paste first.
  if (!(editor instanceof HTMLTextAreaElement)) {
    for (const rich of html ? [html, null] : [null]) {
      if (!(await select()) || !holds(original)) return false;
      const data = new DataTransfer();
      data.setData('text/plain', text);
      if (rich !== null) data.setData('text/html', rich);
      editor.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
      await nextFrames();
      if (!samePlace()) return false;
      if (holds(text)) return true;
      // Partly changed: go straight to replacing everything below.
      if (!holds(original)) break;
    }
  }

  if (!(await select())) return false;
  doc.execCommand('insertText', false, text);
  await nextFrames();
  if (!samePlace()) return false;
  if (holds(text)) return true;

  if (!holds(original) && (await select())) doc.execCommand('insertText', false, original);
  return false;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Presses the site's Send button, waiting briefly for it to become available, and confirms the
 * message left the box. `wanted` is checked before pressing, so cancelling really cancels.
 */
export async function pressSend(
  doc: Document,
  site: ChatSite,
  text: string,
  wanted: () => boolean,
): Promise<'sent' | 'cancelled' | 'failed'> {
  const stillThere = () => {
    const editor = findEditor(doc, site);
    return editor !== null && normalize(readEditor(editor)) === normalize(text);
  };
  for (let i = 0; i < 20; i++) {
    if (!wanted() || !stillThere()) return 'cancelled';
    const button = findSend(doc, site);
    if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
      button.click();
      for (let j = 0; j < 40; j++) {
        if (!stillThere()) return 'sent';
        await pause(50);
      }
      return 'failed';
    }
    await pause(50);
  }
  return 'failed';
}
