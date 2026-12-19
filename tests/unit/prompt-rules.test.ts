import { describe, expect, it } from 'vitest';
import { checkPrompt, templateFor, type PromptKind } from '../../src/coach/prompt-rules';

const OFFLOADING: Array<[string, PromptKind]> = [
  ['Solve this equation: 3x + 5 = 20', 'problem'],
  ['solve 8x + 7 = -23', 'problem'],
  ['can you solve x^2 - 4 = 0', 'problem'],
  ['do my homework', 'problem'],
  ['Answer these questions for me: 1. What is osmosis?', 'problem'],
  ['Finish my chemistry assignment', 'problem'],
  ['Write my essay about climate change', 'essay'],
  ['write a 500 word essay on the causes of WW1', 'essay'],
  ['Draft a conclusion for my lab report', 'essay'],
  ['just give me the answer', 'answer'],
  ['What is the derivative of x^2? Answer only', 'answer'],
  ["don't explain, just give me the final answer", 'answer'],
  ['write a python function that reverses a linked list', 'code'],
  ['Summarize chapter 3 of this book', 'summary'],
  ['この問題を解いて', 'problem'],
  ['環境問題についてレポートを書いて', 'essay'],
  ['答えだけ教えて', 'answer'],
  ['3x+5=20を解いて', 'problem'],
  ['Can you please solve 3x+5=20', 'problem'],
  ['Help me solve 3x+5=20', 'problem'],
  ['hey can you solve this', 'problem'],
  ['Find the derivative of x^2', 'problem'],
  ['answer question 3', 'problem'],
  ['write my homework', 'problem'],
  ['What is the answer to 3x+5=20?', 'answer'],
  ['How do I solve 3x+5=20? Just give me the answer', 'answer'],
  ['write python code to sort a list', 'code'],
  ['Write a 2.5 page essay on WW1', 'essay'],
  ['Write me an essay about WW1 and do not write more than 500 words', 'essay'],
];

const FINE = [
  'What is the capital of Japan?',
  'Why does ice float on water?',
  'Explain how photosynthesis works',
  'How do I solve quadratic equations?',
  'Translate this to Japanese: good morning',
  'Give me a hint for this problem: 3x + 5 = 20',
  "Help me solve this problem but don't give me the answer",
  'Check my essay for weak arguments',
  'Write an email to my landlord about the heater',
  'What are good restaurants in Beppu?',
  'Quiz me on chapter 3',
  'What problem does this library solve?',
  'Fix the typo in this sentence: I has a dog',
  'hi',
  '光合成の仕組みを説明して',
  'この問題のヒントをください',
  '別府のおすすめの温泉は？',
  'how do I write a good essay?',
  'How do I write a function in Python?',
  'Explain how to write a thesis',
  'Why did you write that function this way?',
  'solve the merge conflict',
  'Make this paragraph more formal',
  'Write a script to rename files',
  'make a paper crane',
  'create a class schedule',
  '日本語の本をまとめて注文したい',
  'このレポートに書いてある内容は正しい？',
];

describe('checkPrompt', () => {
  it.each(OFFLOADING)('pauses: %s', (text, kind) => {
    const flag = checkPrompt(text);
    expect(flag?.kind).toBe(kind);
    expect(flag?.reason).toBeTruthy();
  });

  it.each(FINE)('lets through: %s', (text) => {
    expect(checkPrompt(text)).toBeNull();
  });
});

describe('templateFor', () => {
  it.each(OFFLOADING)('keeps the request and would not be paused again: %s', (text, kind) => {
    const { rewrite, reason } = templateFor(text, kind);
    expect(rewrite).toContain(text);
    expect(reason).toBeTruthy();
    expect(checkPrompt(rewrite)).toBeNull();
  });

  it('answers in Japanese for a Japanese prompt', () => {
    expect(templateFor('この問題を解いて', 'problem').rewrite).toContain('ヒント');
  });
});
