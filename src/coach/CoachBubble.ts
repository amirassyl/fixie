/**
 * The chosen character on the edge of the message box, with one short line beside it.
 * The message itself is only ever shown and edited in the chat's own box. Lives in a closed
 * shadow root so the chat page can't read or style it.
 */
import { Character } from '../character/Character';
import characterCss from '../character/character.css?inline';
import { DESIGN_INFO } from '../character/characters/designs';
import overlayCss from '../content/overlay/overlay.css?inline';
import { prefersReducedMotion } from '../content/overlay/Overlay';
import type { CharacterDesignId, Settings } from '../shared/types';
import coachCss from './coach.css?inline';

export type BubbleState = 'thinking' | 'swapped' | 'undone' | 'notice';

export interface BubbleAction {
  label: string;
  run(): void;
}

/** How each character stands on the box: the size it's drawn at, and the room it takes up. */
const STANCE: Record<CharacterDesignId, { size: number; width: number; height: number }> = {
  dot: { size: 64, width: 22, height: 22 },
  'fairy-frog': { size: 64, width: 49, height: 62 },
  'walking-fish': { size: 76, width: 76, height: 62 },
};
const INSET = 24;
const MARGIN = 12;

/** The visible, rounded box around the editor. Not every site wraps it in a form. */
function frameOf(editor: HTMLElement, win: Window): HTMLElement {
  let node: HTMLElement | null = editor;
  for (let i = 0; node && i < 10; i++, node = node.parentElement) {
    if (parseFloat(win.getComputedStyle(node).borderTopLeftRadius) >= 12) return node;
  }
  return editor.closest('form') ?? editor;
}

export class CoachBubble {
  readonly host: HTMLElement;
  state: BubbleState = 'thinking';
  private readonly nudge: HTMLDivElement;
  private readonly bubble: HTMLDivElement;
  private readonly line: HTMLSpanElement;
  private readonly button: HTMLButtonElement;
  private readonly buddy: Character;
  private readonly win: Window;
  private readonly frame: HTMLElement;
  private readonly resized: ResizeObserver;
  private action: BubbleAction | null = null;

  constructor(
    private readonly doc: Document,
    editor: HTMLElement,
    settings: Settings,
  ) {
    this.win = doc.defaultView ?? window;
    this.frame = frameOf(editor, this.win);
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
    const root = this.host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${characterCss}\n${overlayCss}\n${coachCss}`);
    root.adoptedStyleSheets = [sheet];

    const { design, name, intensity } = settings.character;
    const stance = STANCE[design];
    const layer = this.el('div', 'tb-layer');
    layer.style.setProperty('--tb-accent', DESIGN_INFO[design].accent);
    this.nudge = this.el('div', 'fx-nudge');
    this.nudge.dataset.design = design;

    const spot = this.el('div', 'fx-buddy');
    spot.style.width = `${stance.width}px`;
    spot.style.height = `${stance.height}px`;
    this.buddy = new Character(doc, {
      design,
      sizePx: stance.size,
      intensity,
      reducedMotion: prefersReducedMotion(settings.behavior.reducedMotion, this.win),
      slingshot: false,
      sound: false,
      name,
      mode: 'preview',
      interactive: false,
    });
    this.buddy.mount(spot);

    this.bubble = this.el('div', 'fx-bubble');
    this.bubble.setAttribute('role', 'status');
    this.line = this.el('span', 'fx-line');
    this.button = this.el('button', 'fx-action');
    this.button.type = 'button';
    this.button.addEventListener('click', () => this.action?.run());
    // Clicking here must not take the cursor out of the message box.
    this.bubble.addEventListener('mousedown', (event) => event.preventDefault());

    this.nudge.append(spot, this.bubble);
    layer.append(this.nudge);
    root.append(layer);
    this.showThinking(name);

    doc.documentElement.append(this.host);
    this.place();
    this.win.addEventListener('resize', this.place);
    this.resized = new ResizeObserver(this.place);
    this.resized.observe(this.frame);
    this.win.requestAnimationFrame(() => this.nudge.classList.add('fx-on'));
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
  ): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    node.className = className;
    return node;
  }

  private set(state: BubbleState): void {
    this.state = state;
    this.nudge.dataset.state = state;
  }

  private showThinking(name: string): void {
    this.set('thinking');
    const dots = this.el('span', 'fx-dots');
    dots.setAttribute('role', 'img');
    dots.setAttribute('aria-label', `${name} is thinking`);
    dots.append(this.el('i', ''), this.el('i', ''), this.el('i', ''));
    this.bubble.replaceChildren(dots);
    this.buddy.preview('walking');
  }

  /** One line, with at most one thing to click. */
  show(state: 'swapped' | 'notice', line: string, action: BubbleAction | null = null): void {
    this.set(state);
    this.line.textContent = line;
    this.action = action;
    this.button.textContent = action?.label ?? '';
    this.bubble.replaceChildren(this.line, ...(action ? [this.button] : []));
    this.buddy.preview('idle');
    this.place();
  }

  /** Just the character: the message is theirs again and there is nothing to say. */
  showUndone(): void {
    this.set('undone');
    this.action = null;
    this.bubble.replaceChildren();
    this.place();
  }

  /** Stands on the top edge of the message box, which moves as the text grows. */
  place = (): void => {
    const box = this.frame.getBoundingClientRect();
    const { innerWidth, innerHeight } = this.win;
    const left = Math.min(box.left + INSET, innerWidth - MARGIN - this.nudge.offsetWidth);
    this.nudge.style.left = `${Math.max(MARGIN, left)}px`;
    this.nudge.style.bottom = `${innerHeight - box.top}px`;
  };

  destroy(): void {
    this.win.removeEventListener('resize', this.place);
    this.resized.disconnect();
    this.buddy.destroy();
    this.host.remove();
  }
}
