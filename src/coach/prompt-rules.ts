/**
 * The instant, on-device check that decides whether a prompt hands over the thinking.
 * Only prompts flagged here are held, and only those are ever sent to the coach server.
 */
export type PromptKind = 'essay' | 'problem' | 'code' | 'summary' | 'answer';

export interface Flag {
  kind: PromptKind;
  reason: string;
}

export interface Coaching {
  reason: string;
  rewrite: string;
}

/** The person already asked to be guided, so there is nothing to improve. */
const GUIDED = [
  /\b(?:don'?t|do not|without|not)\s+(?:just\s+)?(?:giv(?:e|ing)|tell(?:ing)?|show(?:ing)?|solv(?:e|ing)|writ(?:e|ing)|reveal(?:ing)?)\b/i,
  /\b(?:hints?|quiz me|guide me|check my|feedback on my|review my|help me understand|teach me|ask me)\b/i,
  /答え(?:は|を)?(?:言わ|教え|出さ|書か)ない|ヒント|理解したい|添削/,
];

const RULES: ReadonlyArray<[PromptKind, RegExp]> = [
  [
    'answer',
    /\b(?:just|only)\s+(?:give|tell|send|show)\s+me\s+the\s+(?:final\s+)?(?:answers?|solutions?)\b|\bgive me the (?:final )?(?:answers?|solutions?)\b|\b(?:answer|solution)s? only\b|\bno explanations?\b|\bwithout (?:any )?explanations?\b/i,
  ],
  [
    'essay',
    /\b(?:write|draft|finish|complete|generate|make)\b[^.?!\n]{0,60}\b(?:essay|paper|report|thesis|paragraph|reflection|introduction|conclusion|discussion post|lab report|speech|book review|case study)\b/i,
  ],
  [
    'code',
    /\b(?:write|code|implement|create|generate)\b[^.?!\n]{0,50}\b(?:function|program|script|algorithm|class|sql query)\b/i,
  ],
  [
    'problem',
    /\b(?:solve|do|finish|complete|answer)\s+(?:this|these|that|my|the|all)\b[^.?!\n]{0,40}\b(?:problems?|equations?|questions?|exercises?|homework|assignments?|quiz|worksheet|integrals?|proofs?|problem set|pset)\b|^\s*(?:please\s+|can you\s+|could you\s+)?(?:solve|prove)\b|\bdo (?:it|this|my \w+) for me\b|\bdo my (?:homework|assignment)\b/i,
  ],
  [
    'summary',
    /\b(?:summari[sz]e|give me (?:a|the) summary of|tl;?dr)\b[^.?!\n]{0,60}\b(?:chapters?|articles?|books?|papers?|readings?|lectures?|novel|textbook)\b/i,
  ],
  [
    'answer',
    /答え(?:だけ|を)?(?:教えて|ください|出して|ちょうだい)|正解を教えて|説明(?:は)?(?:不要|いらない)/,
  ],
  [
    'essay',
    /(?:レポート|作文|エッセイ|小論文|論文|感想文|志望理由書)[^。\n]{0,20}(?:書いて|作って|作成して|完成させて)/,
  ],
  ['code', /(?:コード|プログラム|関数|スクリプト)[^。\n]{0,20}(?:書いて|作って|作成して)/],
  ['problem', /(?:問題|宿題|課題|方程式|積分|式)[^。\n]{0,20}(?:解いて|やって|答えて|終わらせて)/],
  ['summary', /(?:章|記事|本|論文|教科書|講義)[^。\n]{0,20}(?:要約して|まとめて)/],
];

const EN: Record<PromptKind, { reason: string; ask: string }> = {
  essay: {
    reason: "Writing it is how you find out what you think. Let's keep that part yours.",
    ask: 'Please don’t write it for me. Ask me two or three questions to draw out my own argument, then help me build an outline from my answers.',
  },
  problem: {
    reason: "You'll remember this one better if you take the first step.",
    ask: 'Please don’t give me the final answer. Ask what I’ve tried so far, then give me one hint at a time and check each step I take.',
  },
  code: {
    reason: "Planning the logic is the part that sticks. Let's keep that with you.",
    ask: 'Please don’t write the full solution. Ask me how I would approach it, point out gaps in my plan, then review the code I write.',
  },
  summary: {
    reason: 'Finding the main idea yourself is what makes a reading stick.',
    ask: 'Please don’t give me a summary yet. Ask me what I think the main points are, then tell me what I missed or got wrong.',
  },
  answer: {
    reason: "An answer on its own fades fast. Getting there yourself doesn't.",
    ask: 'Please don’t give me the answer straight away. Ask what I already know, then guide me with one hint at a time.',
  },
};

const JA: Record<PromptKind, { reason: string; ask: string }> = {
  essay: {
    reason: '書くことで自分の考えが見えてきます。そこは自分でやってみませんか？',
    ask: '代わりに書かないでください。答えは書かないで、私の考えを引き出す質問を2〜3個してから、私の回答をもとに構成を一緒に考えてください。',
  },
  problem: {
    reason: '最初の一歩を自分で踏み出すと、ずっと記憶に残ります。',
    ask: '最終的な答えは教えないでください。どこまで考えたかを聞いてから、ヒントを一つずつ出してください。',
  },
  code: {
    reason: 'ロジックを自分で考えることが、いちばん身につきます。',
    ask: '完成したコードは書かないでください。まず私の考え方を聞き、足りない点のヒントを出してから、私が書いたコードを見てください。',
  },
  summary: {
    reason: '要点を自分で見つけると、内容が頭に残ります。',
    ask: 'まだ要約しないでください。私が考える要点を聞いてから、抜けている点をヒントとして教えてください。',
  },
  answer: {
    reason: '答えだけだと、すぐに忘れてしまいます。',
    ask: 'すぐに答えは教えないでください。私が知っていることを聞いてから、ヒントを一つずつ出してください。',
  },
};

const isJapanese = (text: string) => /[\u3040-\u30ff]/.test(text);

/** Returns why a prompt should be paused, or null to let it through untouched. */
export function checkPrompt(text: string): Flag | null {
  const prompt = text.replace(/[’‘]/g, "'").trim();
  if (prompt.length < 4) return null;
  if (GUIDED.some((pattern) => pattern.test(prompt))) return null;
  const kind = RULES.find(([, pattern]) => pattern.test(prompt))?.[0];
  if (!kind) return null;
  return { kind, reason: (isJapanese(prompt) ? JA : EN)[kind].reason };
}

/** The rewrite used when the coach server is unreachable, slow or turned off. */
export function templateFor(text: string, kind: PromptKind): Coaching {
  const prompt = text.trim();
  const ja = isJapanese(prompt);
  const { reason, ask } = (ja ? JA : EN)[kind];
  const lead = ja ? '取り組んでいること：' : 'Here’s what I’m working on:';
  return { reason, rewrite: `${lead}\n${prompt}\n\n${ask}` };
}
