/**
 * Stand-in chat page for coach-e2e.mjs. Uses the same editor libraries as the real sites
 * (ProseMirror for ChatGPT and Claude, Quill for Gemini). Sent messages go to window.sent.
 */
import { baseKeymap } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { schema } from 'prosemirror-schema-basic';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import Quill from 'quill';

window.sent = [];
const form = document.querySelector('form');
const button = document.querySelector('#send');
const host = location.hostname;
let read;
let clear;

const send = () => {
  const text = read().trim();
  if (!text) return;
  window.sent.push(text);
  const bubble = document.createElement('p');
  bubble.textContent = text;
  document.querySelector('#log').append(bubble);
  clear();
};
// Like React, the button only becomes usable once the editor's own state has text.
const sync = () => {
  button.disabled = !read().trim();
};

if (host === 'gemini.google.com') {
  const box = document.createElement('rich-textarea');
  box.style.display = 'block';
  box.append(document.createElement('div'));
  form.prepend(box);
  const quill = new Quill(box.firstChild, { modules: { toolbar: false } });
  read = () => quill.getText();
  clear = () => quill.setText('');
  quill.on('text-change', sync);
  quill.root.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        send();
      }
    },
    true,
  );
  button.className = 'send-button';
} else {
  const fresh = () =>
    EditorState.create({
      schema,
      plugins: [keymap({ Enter: () => (send(), true) }), keymap(baseKeymap)],
    });
  const view = new EditorView(form, {
    state: fresh(),
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      sync();
    },
  });
  form.prepend(view.dom);
  read = () => view.state.doc.textBetween(0, view.state.doc.content.size, '\n');
  clear = () => {
    view.updateState(fresh());
    sync();
  };
  if (host === 'claude.ai') {
    view.dom.dataset.testid = 'chat-input';
    button.dataset.testid = 'chat-input-send';
  } else {
    view.dom.id = 'prompt-textarea';
    button.dataset.testid = 'send-button';
  }
}
button.type = 'button';
button.addEventListener('click', send);
sync();

// Chat sites pull stray typing into their own box; the card has to survive that.
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !form.contains(e.target)) {
      form.querySelector('[contenteditable]').focus();
    }
  },
  true,
);
