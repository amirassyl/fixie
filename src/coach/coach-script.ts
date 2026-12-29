/**
 * Runs on ChatGPT, Claude and Gemini. Catches a message just before it is sent; if it hands
 * over the thinking, holds it and puts a better version in the box. Everything else passes
 * untouched.
 *
 * Runs at document_start so these window listeners come before the page's own.
 */
import { builtInNote } from '../recall/deck';
import { LOCAL_KEYS } from '../shared/storage';
import { validateSettings } from '../shared/settings';
import type { CoachPause, CoachResult, RecallNote, Settings } from '../shared/types';
import { chatSiteFor, type ChatSite } from './chat-sites';
import { CoachBubble } from './CoachBubble';
import {
  findEditor,
  findSend,
  normalize,
  pressSend,
  readEditor,
  replaceText,
  typingElsewhere,
} from './editor';
import { checkPrompt, isJapanese, templateFor, type Flag } from './prompt-rules';

const KEY_EVENTS = ['keydown', 'keypress', 'keyup'] as const;
/** Everything that can come just before a person changes the message. */
const EDIT_EVENTS = ['beforeinput', 'paste', 'cut', 'drop'] as const;
/** A second tap of Enter right after the swap must not send something nobody has read. */
const SETTLE_MS = 700;
const WATCH_MS = 400;

const LINES = {
  en: { tip: 'Try it this way. You’ll learn more.', undo: 'Undo' },
  ja: { tip: 'こう聞くと、もっと身につきます。', undo: '元に戻す' },
};

class Coach {
  private settings: Settings = validateSettings(undefined);
  private bubble: CoachBubble | null = null;
  private paused: CoachPause | null = null;
  /** True while Fixie itself is changing or sending the message. */
  private busy = false;
  /**
   * What the box holds once the person has been offered a better version: that version, their
   * own after Undo, or their edits to either. It sends without another pause.
   */
  private cleared: string | null = null;
  /** The question to keep once this message is sent. */
  private recall: RecallNote | null = null;
  private settledAt = 0;
  /** Goes up when the person edits, so a send being confirmed isn't mistaken for one. */
  private edits = 0;
  /** An edit has begun and its result hasn't been read yet; fast typing overlaps. */
  private editing = false;
  /** That edit started with the whole message selected, so what follows is a new one. */
  private replacing = false;
  private dimmed: Animation[] = [];
  private watch: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly site: ChatSite) {}

  start(): void {
    void chrome.storage.local.get([LOCAL_KEYS.settings, LOCAL_KEYS.coachPause]).then((stored) => {
      this.settings = validateSettings(stored[LOCAL_KEYS.settings]);
      this.paused = (stored[LOCAL_KEYS.coachPause] as CoachPause | undefined) ?? null;
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const settings = changes[LOCAL_KEYS.settings];
      const paused = changes[LOCAL_KEYS.coachPause];
      if (settings) this.settings = validateSettings(settings.newValue);
      if (paused) this.paused = (paused.newValue as CoachPause | undefined) ?? null;
      if (!this.active) this.close();
    });
    for (const type of KEY_EVENTS) window.addEventListener(type, this.onKey, true);
    for (const type of EDIT_EVENTS) window.addEventListener(type, this.onEdit, true);
    window.addEventListener('click', this.onClick, true);
  }

  /** False once this copy is orphaned by an extension reload: then it must not block anything. */
  private get active(): boolean {
    if (this.paused && (this.paused.until === null || Date.now() < this.paused.until)) return false;
    return Boolean(chrome.runtime?.id) && this.settings.enabled && this.settings.coach.enabled;
  }

  private holds(text: string): boolean {
    const editor = findEditor(document, this.site);
    return editor !== null && normalize(readEditor(editor)) === normalize(text);
  }

  private onKey = (event: KeyboardEvent): void => {
    const inBubble = this.bubble !== null && event.target === this.bubble.host;
    // Chat sites grab stray typing for their own message box.
    if (inBubble) event.stopImmediatePropagation();
    if (event.type !== 'keydown') return;
    // Enter that confirms Japanese (or other IME) text isn't a send, nor is Esc that cancels it.
    const composing = event.isComposing || event.keyCode === 229;
    const editor = findEditor(document, this.site);
    const inEditor = editor !== null && event.composedPath().includes(editor);

    if (event.key === 'Escape' && !composing && this.bubble) {
      if (!inBubble && !inEditor && this.bubble.state !== 'thinking') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.close();
      editor?.focus();
      return;
    }
    if (!inEditor) return;
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !composing) {
      if (this.active) this.consider(event, editor);
    } else {
      this.onEdit(event);
    }
  };

  private onClick = (event: MouseEvent): void => {
    const send = this.active ? findSend(document, this.site) : null;
    if (!send || !event.composedPath().includes(send)) return;
    const editor = findEditor(document, this.site);
    if (editor) this.consider(event, editor);
  };

  /** Follows the person's own edits, so what they make of the new version isn't paused again. */
  private onEdit = (event: Event): void => {
    if (this.busy || !event.isTrusted || (!this.bubble && this.cleared === null)) return;
    const editor = findEditor(document, this.site);
    if (!editor || !event.composedPath().includes(editor)) return;
    const before = normalize(readEditor(editor));
    if (normalize(getSelection()?.toString() ?? '') === before) this.replacing = true;
    if (this.editing) return;
    // Another conversation's draft: nothing we said applies to it.
    if (this.cleared !== null && before !== this.cleared) this.forget();
    this.editing = true;
    setTimeout(() => {
      const { replacing } = this;
      this.editing = this.replacing = false;
      if (this.busy || !editor.isConnected) return;
      const after = normalize(readEditor(editor));
      if (after === before) return;
      if (after) this.edits++;
      if (!after || replacing) return this.forget();
      if (this.cleared !== null) this.cleared = after;
      // Undo stays within reach while they adjust the new version.
      if (this.bubble?.state !== 'swapped') this.close();
    });
  };

  private consider(event: Event, editor: HTMLElement): void {
    // Our own clicks are synthetic; only a person's action is ever held.
    if (!event.isTrusted) return;
    const hold = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if (this.busy) return hold();
    const text = readEditor(editor);
    if (this.cleared !== null) {
      if (normalize(text) === this.cleared) {
        const held = event instanceof KeyboardEvent && event.repeat;
        if (this.bubble && (held || Date.now() < this.settledAt)) return hold();
        void this.confirmSent(text);
        return;
      }
      this.forget();
    }
    const flag = checkPrompt(text);
    if (!flag) return;
    hold();
    if (!this.bubble) void this.open(editor, text, flag);
  }

  private async open(editor: HTMLElement, text: string, flag: Flag): Promise<void> {
    const bubble = new CoachBubble(document, editor, this.settings);
    this.bubble = bubble;
    this.recall = null;
    this.dim(editor);
    this.watch = setInterval(() => {
      if (this.busy) return;
      // Sent, or the page moved to another conversation.
      if (this.holds(this.cleared ?? text)) bubble.place();
      else this.close();
    }, WATCH_MS);

    const result = (await chrome.runtime
      .sendMessage({ type: 'COACH_REWRITE', prompt: text })
      .catch(() => null)) as CoachResult | null;
    if (this.bubble !== bubble) return; // cancelled, or edited meanwhile

    this.busy = true;
    try {
      // The box may now belong to another conversation: never touch a message we didn't pause.
      if (!this.holds(text) || typingElsewhere(editor)) return this.close();
      if (result?.ok && !result.offloading) {
        // The quick check was too strict: send it as written.
        await this.sendAsWritten(bubble, text);
        return;
      }
      this.recall = (result?.ok && result.recall) || builtInNote(text);
      const rewrite = result?.ok ? result.rewrite : templateFor(text, flag.kind).rewrite;
      await this.swap(bubble, text, rewrite);
    } finally {
      this.busy = false;
    }
  }

  /** Puts the better version in the chat's own box, unsent. */
  private async swap(bubble: CoachBubble, text: string, rewrite: string): Promise<void> {
    const words = isJapanese(text) ? LINES.ja : LINES.en;
    const editor = findEditor(document, this.site);
    const html = editor?.innerHTML;
    const landed = editor !== null && (await replaceText(editor, rewrite));
    this.undim();
    if (this.bubble !== bubble) {
      // Cancelled halfway: give them their own words back.
      if (landed && this.holds(rewrite)) await replaceText(editor, text, html);
      return;
    }
    if (!landed && !this.holds(text)) return this.close();
    this.settledAt = Date.now() + SETTLE_MS;
    if (landed) {
      this.cleared = normalize(rewrite);
      bubble.show('swapped', words.tip, {
        label: words.undo,
        run: () => void this.undo(bubble, text, html),
      });
    } else {
      this.cleared = normalize(text);
      this.offerCopy(bubble, 'I can’t change the text here.', 'Copy a better one', rewrite);
    }
  }

  private async undo(bubble: CoachBubble, text: string, html?: string): Promise<void> {
    if (this.busy || this.bubble !== bubble) return;
    const editor = findEditor(document, this.site);
    if (!editor || this.cleared === null || !this.holds(this.cleared)) return this.close();
    this.busy = true;
    try {
      const landed = await replaceText(editor, text, html);
      if (landed) this.cleared = normalize(text);
      if (this.bubble !== bubble) return;
      if (landed) {
        bubble.showUndone();
      } else {
        this.offerCopy(bubble, 'I can’t change it back here.', 'Copy yours', text);
      }
    } finally {
      this.busy = false;
    }
  }

  private offerCopy(bubble: CoachBubble, line: string, label: string, text: string): void {
    const run = () =>
      void navigator.clipboard.writeText(text).then(
        () => bubble.show('notice', 'Copied. Paste it into the box.'),
        () => bubble.show('notice', 'I couldn’t copy it either. Your message is unsent.'),
      );
    bubble.show('notice', line, { label, run });
  }

  private async sendAsWritten(bubble: CoachBubble, text: string): Promise<void> {
    const outcome = await pressSend(document, this.site, text, () => this.bubble === bubble);
    if (this.bubble !== bubble) return;
    if (outcome !== 'failed') {
      this.close();
      const editor = findEditor(document, this.site);
      if (editor && !typingElsewhere(editor)) editor.focus();
      return;
    }
    this.undim();
    this.cleared = normalize(text);
    bubble.show('notice', 'Your message is ready. Press Enter to send it.');
  }

  /** The site sends the message itself; this only notices that it left the box. */
  private async confirmSent(text: string): Promise<void> {
    const { recall, edits } = this;
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (this.edits !== edits) return;
      if (!this.holds('')) continue;
      if (recall && this.recall === recall) {
        this.recall = null;
        void chrome.runtime.sendMessage({ type: 'RECALL_SAVE', ...recall }).catch(() => null);
      }
      if (this.cleared === normalize(text)) this.forget();
      return;
    }
  }

  /** Fades the paused message without touching the page's own styles or markup. */
  private dim(editor: HTMLElement): void {
    const fade = (el: HTMLElement | null, opacity: number) =>
      el?.animate([{ opacity }], { duration: 160, fill: 'forwards' });
    this.dimmed = [fade(editor, 0.4), fade(findSend(document, this.site), 0.3)].filter(
      (animation) => animation !== undefined,
    );
  }

  private undim(): void {
    for (const animation of this.dimmed) animation.cancel();
    this.dimmed = [];
  }

  private forget(): void {
    this.cleared = null;
    this.close();
  }

  private close(): void {
    clearInterval(this.watch);
    this.undim();
    this.bubble?.destroy();
    this.bubble = null;
  }
}

const site = chatSiteFor(location.hostname);
const scope = globalThis as { __fixieCoach?: boolean };
if (site && !scope.__fixieCoach) {
  scope.__fixieCoach = true;
  new Coach(site).start();
}
