/**
 * Stand-in chat page for coach-e2e.mjs. Uses the same editor libraries as the real sites
 * (ProseMirror for ChatGPT and Claude, Lexical for Gemini). Sent messages go to window.sent.
 */
import { registerPlainText } from '@lexical/plain-text';
import {
  $createParagraphNode,
  $getRoot,
  COMMAND_PRIORITY_HIGH,
  createEditor,
  KEY_ENTER_COMMAND,
} from 'lexical';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { schema } from 'prosemirror-schema-basic';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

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
  const box = document.createElement('div');
  box.contentEditable = 'true';
  box.setAttribute('role', 'textbox');
  form.prepend(box);
  const editor = createEditor({ onError: (e) => console.error(e) });
  editor.setRootElement(box);
  registerPlainText(editor);
  read = () => editor.getEditorState().read(() => $getRoot().getTextContent());
  clear = () =>
    editor.update(() => {
      $getRoot().clear().append($createParagraphNode()).selectEnd();
    });
  clear();
  editor.registerUpdateListener(sync);
  editor.registerCommand(
    KEY_ENTER_COMMAND,
    (e) => {
      if (e.shiftKey) return false;
      e.preventDefault();
      send();
      return true;
    },
    COMMAND_PRIORITY_HIGH,
  );
  button.setAttribute('aria-label', 'Send message');
} else {
  const fresh = () =>
    EditorState.create({
      schema,
      plugins: [
        keymap({
          Enter: () => (send(), true),
          'Shift-Enter': (state, dispatch) => {
            dispatch(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()));
            return true;
          },
        }),
        keymap(baseKeymap),
      ],
    });
  const view = new EditorView(form, {
    state: fresh(),
    dispatchTransaction(tr) {
      // A site that rejects changes it didn't make itself: put the old text back on screen.
      if (window.locked && tr.docChanged) return view.updateState(view.state);
      view.updateState(view.state.apply(tr));
      sync();
    },
  });
  form.prepend(view.dom);
  read = () => view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n');
  clear = () => {
    view.updateState(fresh());
    sync();
  };
  window.toggleBold = () => toggleMark(schema.marks.strong)(view.state, view.dispatch);
  window.switchChat = (draft) => {
    view.updateState(fresh());
    view.dispatch(view.state.tr.insertText(draft));
  };
  if (host === 'claude.ai') {
    view.dom.dataset.testid = 'chat-input';
    button.dataset.testid = 'chat-input-send';
  } else {
    // As on the live site: no id on the box, only a role, and a plain submit button.
    view.dom.setAttribute('role', 'textbox');
    button.setAttribute('aria-label', 'Send');
  }
}
button.type = 'submit';
form.addEventListener('submit', (e) => {
  e.preventDefault();
  send();
});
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
