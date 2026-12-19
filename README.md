# Fixie

**Focus + pixie.** A tiny companion in your browser that protects your thinking.

Built at JAPAN BY CHOICE: Global Builders Hackathon (Beppu, December 19–20, 2026).

## Status

- [x] Closes distracting tabs (from Tablin)
- [ ] Rewrites answer-seeking chatbot prompts into ones that help you learn
- [ ] Speeds up clearly each time you come back
- [ ] New characters: dot, fairy frog, walking fish
- [ ] Goal and thinking score

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/`.

Run all checks with `npm run check`.

## Built on Tablin

Fixie started from [Tablin](https://github.com/Krishiv-Vaid/tablin) by Krishiv Vaid, used under the
[MIT License](LICENSE). The tab-closing engine, focus timer, achievements and original character
come from Tablin, and its commits are kept in this repository's history. Everything after the
commit "chore: start Fixie from Tablin" was made for the hackathon. The original README is in
[docs/TABLIN-README.md](docs/TABLIN-README.md).
