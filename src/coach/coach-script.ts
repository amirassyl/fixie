/**
 * Runs on ChatGPT, Claude and Gemini. Catches a message just before it is sent; if it hands
 * over the thinking, holds it and offers a better version. Everything else passes untouched.
 *
 * Runs at document_start so these window listeners come before the page's own.
 */
import { LOCAL_KEYS } from '../shared/storage';
import { validateSettings } from '../shared/settings';
import type { CoachResult, Settings } from '../shared/types';
import { chatSiteFor, type ChatSite } from './chat-sites';
import { CoachCard } from './CoachCard';
import { findEditor, findSend, normalize, pressSend, readEditor, replaceText } from './editor';
import { checkPrompt, templateFor, type Flag } from './prompt-rules';

const KEY_EVENTS = ['keydown', 'keypress', 'keyup'] as const;

class Coach {
  private settings: Settings = validateSettings(undefined);
  private card: CoachCard | null = null;
  /** True while Fixie itself is changing or sending the message. */
  private busy = false;
  /** Text the person already decided to send, if the Send button couldn't be pressed for them. */
  private approved: string | null = null;

  constructor(private readonly site: ChatSite) {}

  start(): void {
    void chrome.storage.local.get(LOCAL_KEYS.settings).then((stored) => {
      this.settings = validateSettings(stored[LOCAL_KEYS.settings]);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      const change = changes[LOCAL_KEYS.settings];
      if (area !== 'local' || !change) return;
      this.settings = validateSettings(change.newValue);
      if (!this.active) this.close();
    });
    for (const type of KEY_EVENTS) window.addEventListener(type, this.onKey, true);
    window.addEventListener('click', this.onClick, true);
    window.addEventListener('input', this.onInput, true);
  }

  /** False once this copy is orphaned by an extension reload: then it must not block anything. */
  private get active(): boolean {
    return Boolean(chrome.runtime?.id) && this.settings.enabled && this.settings.coach.enabled;
  }

  private onKey = (event: KeyboardEvent): void => {
    if (this.card && event.target === this.card.host) {
      event.stopImmediatePropagation();
      this.card.handleKey(event);
      return;
    }
    if (event.type !== 'keydown' || event.key !== 'Enter' || event.shiftKey || event.altKey) return;
    // Enter that confirms Japanese (or other IME) text isn't a send.
    if (event.isComposing || event.keyCode === 229) return;
    const editor = this.active ? findEditor(document, this.site) : null;
    if (editor && event.composedPath().includes(editor)) this.consider(event, editor);
  };

  private onClick = (event: MouseEvent): void => {
    const send = this.active ? findSend(document, this.site) : null;
    if (!send || !event.composedPath().includes(send)) return;
    const editor = findEditor(document, this.site);
    if (editor) this.consider(event, editor);
  };

  /** Going back to the message box to edit means the card is no longer about this text. */
  private onInput = (event: Event): void => {
    if (!this.card || this.busy || event.target === this.card.host) return;
    const editor = findEditor(document, this.site);
    if (editor && event.composedPath().includes(editor)) this.close();
  };

  private consider(event: Event, editor: HTMLElement): void {
    // Our own clicks are synthetic; only a person's action is ever held.
    if (!event.isTrusted) return;
    const text = readEditor(editor);
    if (this.approved !== null && normalize(text) === this.approved) {
      this.approved = null;
      return;
    }
    const flag = checkPrompt(text);
    if (!flag && !this.busy) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (flag && !this.card && !this.busy) void this.open(editor, text, flag);
  }

  private async open(editor: HTMLElement, text: string, flag: Flag): Promise<void> {
    const card = new CoachCard(document, editor, this.settings, flag.reason, {
      onUse: (rewrite) => void this.sendRewrite(card, rewrite),
      onSendOriginal: () => void this.sendOriginal(card, text),
      onDismiss: () => {
        this.close();
        findEditor(document, this.site)?.focus();
      },
    });
    this.card = card;

    const result = (await chrome.runtime
      .sendMessage({ type: 'COACH_REWRITE', prompt: text })
      .catch(() => null)) as CoachResult | null;
    if (this.card !== card || this.busy) return; // already dismissed or sent

    if (result?.ok && !result.offloading) {
      // The quick check was too strict: send it as written.
      await this.sendOriginal(card, text);
    } else if (result?.ok && result.offloading) {
      card.showSuggestion({ reason: result.reason, rewrite: result.rewrite }, 'ai');
    } else {
      card.showSuggestion(templateFor(text, flag.kind), 'built-in');
    }
  }

  private async sendRewrite(card: CoachCard, rewrite: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const editor = findEditor(document, this.site);
      if (editor && (await replaceText(editor, rewrite))) {
        await this.send(card, rewrite);
        return;
      }
      const copied = await navigator.clipboard.writeText(rewrite).then(
        () => true,
        () => false,
      );
      card.showNotice(
        copied
          ? "I couldn't change the message here, so I copied the new version. Paste it over yours."
          : "I couldn't change the message here. Yours is still in the box, unsent.",
      );
    } finally {
      this.busy = false;
    }
  }

  private async sendOriginal(card: CoachCard, text: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const editor = findEditor(document, this.site);
      if (!editor || normalize(readEditor(editor)) !== normalize(text)) {
        this.close();
        return;
      }
      await this.send(card, text);
    } finally {
      this.busy = false;
    }
  }

  private async send(card: CoachCard, text: string): Promise<void> {
    if (await pressSend(document, this.site)) {
      this.close();
      findEditor(document, this.site)?.focus();
      return;
    }
    this.approved = normalize(text);
    card.showNotice('Your message is ready. Press Enter in the message box to send it.');
  }

  private close(): void {
    this.card?.destroy();
    this.card = null;
  }
}

const site = chatSiteFor(location.hostname);
const scope = globalThis as { __fixieCoach?: boolean };
if (site && !scope.__fixieCoach) {
  scope.__fixieCoach = true;
  new Coach(site).start();
}
