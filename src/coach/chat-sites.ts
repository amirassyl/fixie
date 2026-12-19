/**
 * Where the message box and Send button live on each chat site. First match wins. If no Send
 * selector matches, the message box's own form submit button is used (see findSend).
 * Checked on the live sites on 2026-12-20.
 */
export interface ChatSite {
  id: 'chatgpt' | 'claude' | 'gemini';
  host: string;
  editor: readonly string[];
  send: readonly string[];
}

export const CHAT_SITES: readonly ChatSite[] = [
  {
    id: 'chatgpt',
    host: 'chatgpt.com',
    editor: [
      '#prompt-textarea',
      'form div[contenteditable="true"][role="textbox"]',
      'form div.ProseMirror[contenteditable="true"]',
    ],
    send: [
      'button[data-testid="send-button"]',
      '#composer-submit-button',
      'button[data-composer-submit]',
    ],
  },
  {
    id: 'claude',
    host: 'claude.ai',
    editor: [
      '[data-testid="chat-input"][contenteditable="true"]',
      'div.ProseMirror[contenteditable="true"]',
    ],
    send: ['button[data-testid="chat-input-send"]', 'button[aria-label="Send message"]'],
  },
  {
    id: 'gemini',
    host: 'gemini.google.com',
    editor: [
      'form [contenteditable="true"][role="textbox"]',
      'rich-textarea .ql-editor[contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
    ],
    send: ['button.send-button', 'button[aria-label="Send message"]'],
  },
];

export const CHAT_MATCH_PATTERNS = CHAT_SITES.map((s) => `https://${s.host}/*`);

export function chatSiteFor(hostname: string): ChatSite | null {
  return CHAT_SITES.find((s) => s.host === hostname) ?? null;
}
