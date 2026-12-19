/**
 * The card that appears when a prompt is paused: why, a better version to edit, and
 * two ways to send. Lives in a closed shadow root so the chat page can't read or style it.
 */
import { Character } from '../character/Character';
import characterCss from '../character/character.css?inline';
import { paletteFor } from '../character/characters/palette';
import overlayCss from '../content/overlay/overlay.css?inline';
import { prefersReducedMotion } from '../content/overlay/Overlay';
import type { Settings } from '../shared/types';
import coachCss from './coach.css?inline';
import type { Coaching } from './prompt-rules';

export interface CardCallbacks {
  onUse(text: string): void;
  onSendOriginal(): void;
  onDismiss(): void;
}

const GAP = 14;
const MAX_WIDTH = 540;
const BUDDY_PX = 64;
/** A second tap of Enter right after the pause must not accept something nobody has read. */
const SETTLE_MS = 700;

export class CoachCard {
  readonly host: HTMLElement;
  private readonly root: ShadowRoot;
  private readonly card: HTMLDivElement;
  private readonly reason: HTMLParagraphElement;
  private readonly text: HTMLTextAreaElement;
  private readonly source: HTMLSpanElement;
  private readonly use: HTMLButtonElement;
  private readonly original: HTMLButtonElement;
  private readonly buddy: Character;
  private readonly win: Window;
  private settledAt = Infinity;

  constructor(
    private readonly doc: Document,
    private readonly anchor: HTMLElement,
    settings: Settings,
    reason: string,
    private readonly callbacks: CardCallbacks,
  ) {
    this.win = doc.defaultView ?? window;
    this.host = doc.createElement('fixie-coach');
    for (const [prop, value] of [
      ['position', 'fixed'],
      ['inset', '0'],
      ['z-index', '2147483647'],
      ['pointer-events', 'none'],
      ['display', 'block'],
    ] as const) {
      this.host.style.setProperty(prop, value, 'important');
    }
    const root = (this.root = this.host.attachShadow({ mode: 'closed' }));
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${characterCss}\n${overlayCss}\n${coachCss}`);
    root.adoptedStyleSheets = [sheet];

    const layer = this.el('div', 'tb-layer');
    layer.style.setProperty('--tb-accent', paletteFor(settings.character.color).body);
    this.card = this.el('div', 'fx-card');
    this.card.tabIndex = -1;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-label', `${settings.character.name} paused your message`);

    this.reason = this.el('p', 'fx-reason', reason);
    this.reason.setAttribute('aria-live', 'polite');
    const label = this.el('label', 'fx-label', 'Try sending this instead. You can edit it.');
    label.htmlFor = 'fx-text';
    this.text = this.el('textarea', 'fx-text');
    this.text.id = 'fx-text';
    const row = this.el('div', 'fx-row');
    this.source = this.el('span', 'fx-source');
    this.original = this.el('button', 'tb-btn tb-ghost', 'Send mine anyway');
    this.use = this.el('button', 'tb-btn', 'Use this');
    this.original.type = this.use.type = 'button';
    row.append(this.source, this.original, this.use);

    const buddyBox = this.el('div', 'fx-buddy');
    this.buddy = new Character(doc, {
      design: settings.character.design,
      color: settings.character.color,
      sizePx: BUDDY_PX,
      intensity: settings.character.intensity,
      reducedMotion: prefersReducedMotion(settings.behavior.reducedMotion, this.win),
      slingshot: false,
      sound: false,
      name: settings.character.name,
      mode: 'preview',
      interactive: false,
    });
    this.buddy.mount(buddyBox);

    this.card.append(buddyBox, this.reason, label, this.text, row);
    layer.append(this.card);
    root.append(layer);

    this.use.addEventListener('click', () => {
      const value = this.text.value.trim();
      if (value && this.card.dataset.state === 'ready') this.callbacks.onUse(value);
    });
    this.original.addEventListener('click', () => {
      if (this.card.dataset.state === 'notice') this.callbacks.onDismiss();
      else this.callbacks.onSendOriginal();
    });
    this.text.addEventListener('input', () => {
      this.use.disabled = !this.text.value.trim();
    });

    this.setLoading();
    doc.documentElement.append(this.host);
    this.place();
    this.win.addEventListener('resize', this.place);
    this.card.focus({ preventScroll: true });
    this.win.requestAnimationFrame(() => this.card.classList.add('fx-on'));
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  private setLoading(): void {
    this.card.dataset.state = 'loading';
    this.text.value = 'Writing a better version…';
    this.text.readOnly = true;
    this.use.disabled = true;
    this.buddy.preview('walking');
  }

  showSuggestion(coaching: Coaching, source: 'ai' | 'built-in'): void {
    this.card.dataset.state = 'ready';
    this.reason.textContent = coaching.reason;
    this.text.value = coaching.rewrite;
    this.text.readOnly = false;
    this.use.disabled = false;
    this.source.textContent = source === 'ai' ? 'Written with OpenAI' : 'Built-in suggestion';
    this.text.style.height = 'auto';
    this.text.style.height = `${this.text.scrollHeight + 2}px`;
    this.place();
    this.buddy.preview('idle');
    // Ready for a deliberate Enter, unless the person is already somewhere else in the card.
    this.settledAt = Date.now() + SETTLE_MS;
    if (this.doc.activeElement === this.host) this.use.focus({ preventScroll: true });
  }

  /** Something couldn't be done automatically; say what to do instead. */
  showNotice(message: string): void {
    this.card.dataset.state = 'notice';
    this.reason.textContent = message;
    this.source.textContent = '';
    this.use.hidden = true;
    this.use.style.display = 'none';
    this.original.textContent = 'OK';
    this.settledAt = 0;
    this.place();
    this.original.focus({ preventScroll: true });
  }

  /**
   * Keys pressed inside the card. The caller has already hidden them from the page,
   * because chat sites grab stray typing for their own message box.
   */
  handleKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const presses = event.key === 'Enter' || event.key === ' ';
    if (presses && Date.now() < this.settledAt && this.root.activeElement !== this.text) {
      event.preventDefault();
      return;
    }
    if (event.type !== 'keydown') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.callbacks.onDismiss();
    } else if (event.key === 'Enter' && event.repeat) {
      // Still holding the Enter that was paused: don't let it press a button.
      event.preventDefault();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      this.use.click();
    }
  }

  /** Sits just above the message box, or as close as the window allows. */
  private place = (): void => {
    const box = (this.anchor.closest('form') ?? this.anchor).getBoundingClientRect();
    const { innerWidth, innerHeight } = this.win;
    const width = Math.min(MAX_WIDTH, innerWidth - 24);
    const left = Math.min(
      Math.max(12, box.left + (box.width - width) / 2),
      innerWidth - width - 12,
    );
    this.card.style.width = `${width}px`;
    this.card.style.left = `${left}px`;
    const height = this.card.offsetHeight;
    const top = Math.min(box.top - GAP - height, innerHeight - height - 12);
    this.card.style.top = `${Math.max(BUDDY_PX, top)}px`;
  };

  destroy(): void {
    this.win.removeEventListener('resize', this.place);
    this.buddy.destroy();
    this.host.remove();
  }
}
