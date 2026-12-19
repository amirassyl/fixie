/** Reads, replaces and sends the message in a chat site's own editor. */
import type { ChatSite } from './chat-sites';

type Editor = HTMLElement;

export const normalize = (text: string) => text.replace(/[\s\u200b\ufeff]+/g, ' ').trim();

function first(doc: Document, selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    for (const el of doc.querySelectorAll<HTMLElement>(selector)) {
      // Sites keep hidden fallbacks around; only a rendered one counts.
      if (el.getClientRects().length > 0) return el;
    }
  }
  return null;
}

export const findEditor = (doc: Document, site: ChatSite): Editor | null => first(doc, site.editor);
export const findSend = (doc: Document, site: ChatSite) =>
  first(doc, site.send) as HTMLButtonElement | null;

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

/**
 * Replaces the message through the editor's own input handling, so the site's state
 * stays in step with what is on screen. Returns whether the new text really landed.
 */
export async function replaceText(editor: Editor, text: string): Promise<boolean> {
  const landed = () => normalize(readEditor(editor)) === normalize(text);
  const original = readEditor(editor);

  // Rich editors handle pasted line breaks properly, so try a paste first.
  if (!(editor instanceof HTMLTextAreaElement)) {
    selectAll(editor);
    await nextFrames();
    const data = new DataTransfer();
    data.setData('text/plain', text);
    editor.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    await nextFrames();
    if (landed()) return true;
  }

  selectAll(editor);
  await nextFrames();
  editor.ownerDocument.execCommand('insertText', false, text);
  await nextFrames();
  if (landed()) return true;

  if (normalize(readEditor(editor)) !== normalize(original)) {
    selectAll(editor);
    await nextFrames();
    editor.ownerDocument.execCommand('insertText', false, original);
  }
  return false;
}

/** Presses the site's Send button, waiting briefly for it to become available. */
export async function pressSend(doc: Document, site: ChatSite): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    const button = findSend(doc, site);
    if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
      button.click();
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}
