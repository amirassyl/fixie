/** Softens the page behind the character, so a distracting feed stops being interesting. */
const MAX_PX = 14;
const CLEAR_MS = 300;

export class PageBlur {
  private node: HTMLElement | null = null;
  private px = 0;
  private removal: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly doc: Document) {}

  /** `amount` runs from 0 (clear) to 1. Must first be called before the overlay mounts, to sit under it. */
  set(amount: number): void {
    // Half-pixel steps: smooth to the eye, without repainting the page on every frame.
    const px = Math.round(Math.min(1, Math.max(0, amount)) * MAX_PX * 2) / 2;
    const node = this.node ?? this.attach();
    if (px === this.px) return;
    this.px = px;
    clearTimeout(this.removal);
    node.style.setProperty('backdrop-filter', `blur(${px}px)`, 'important');
  }

  clear(): void {
    if (!this.node) return;
    this.set(0);
    clearTimeout(this.removal);
    this.removal = setTimeout(() => this.destroy(), CLEAR_MS);
  }

  destroy(): void {
    clearTimeout(this.removal);
    this.node?.remove();
    this.node = null;
    this.px = 0;
  }

  private attach(): HTMLElement {
    const node = this.doc.createElement('fixie-blur');
    node.setAttribute('aria-hidden', 'true');
    for (const [prop, value] of [
      ['all', 'initial'],
      ['position', 'fixed'],
      ['inset', '0'],
      ['display', 'block'],
      ['pointer-events', 'none'],
      ['z-index', '2147483647'],
      ['backdrop-filter', 'blur(0px)'],
      ['transition', `backdrop-filter ${CLEAR_MS}ms linear`],
    ] as const) {
      node.style.setProperty(prop, value, 'important');
    }
    this.doc.documentElement.append(node);
    // Take on the clear style first, so the first blur eases in too.
    void node.offsetWidth;
    this.node = node;
    return node;
  }
}
