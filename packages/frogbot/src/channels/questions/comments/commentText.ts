import type { QuestionInput, QuestionOutput } from '../../../tools/question.js';
import type { ChannelQuestionCall } from '../types.js';
import type { CommentHost } from './commentQuestions.js';

const PROMPT_TEXT = 1_000;
const ANSWER_TEXT = 30_000;

type QuestionItem = QuestionInput['questions'][number];

type QuestionAnswer = QuestionOutput['answers'][number];

type QuestionOption = QuestionItem['options'][number];

type EscapeText = (value: string) => string;

type Block = { separator: string; text: string };

/** The Markdown of a question's comments on one host. */
export function commentText({
  commentLimit,
  replyHint,
  escapeReferences,
}: Pick<CommentHost, 'commentLimit' | 'replyHint' | 'escapeReferences'>) {
  const escapeInline: EscapeText = (value) =>
    escapeReferences(
      value
        .replace(/\s+/g, ' ')
        .replace(/[\\`*_{}[\]<>|~&:]/g, '\\$&')
        .replace(/@/g, '@\u200b'),
    );

  const escapeBlock: EscapeText = (value) =>
    value
      .split(/\r?\n/)
      .map((line) =>
        escapeInline(line)
          .replace(/^(\s*)([#>+\-=])/, '$1\\$2')
          .replace(/^(\s*\d+)([.)])/, '$1\\$2'),
      )
      .join('\n');

  const continuedHeading = (item: QuestionItem) => `**${escapeInline(item.header)}** (continued)`;

  function instructions({ item, total }: { item: QuestionItem; total: number }): string {
    return [
      replyHint,
      '- `/answer 1` to choose an option',
      ...(item.multiple && item.options.length > 1 ? ['- `/answer 1, 2` to choose several'] : []),
      ...(item.custom ? ['- `/answer "your answer"` to answer in your own words'] : []),
      `- \`/dismiss\` to decline ${total > 1 ? 'these questions' : 'this question'}`,
    ].join('\n');
  }

  return {
    escapeInline,
    instructions,

    questionPages({ call, q }: { call: ChannelQuestionCall; q: number }): string[] {
      const { questions } = call.input;
      const item = questions[q];

      const blocks: Block[] = [
        { separator: '\n\n', text: escapeBlock(item.question) },
        ...item.options.map((option, index) => ({
          separator: index === 0 ? '\n\n' : '\n',
          text: optionLine({ escapeInline, index, option }),
        })),
        { separator: '\n\n', text: instructions({ item, total: questions.length }) },
      ];

      return pack({
        blocks,
        first: heading({ escapeInline, item, q, total: questions.length }),
        limit: commentLimit,
        next: continuedHeading(item),
      });
    },

    answeredComment({
      answer,
      by,
      call,
      q,
    }: {
      answer?: QuestionAnswer;
      by?: string;
      call: ChannelQuestionCall;
      q: number;
    }): string {
      const { questions } = call.input;
      const values = answer
        ? [...answer.selected, ...(answer.custom ? [`“${answer.custom}”`] : [])].join(', ')
        : '';

      return [
        heading({ escapeInline, item: questions[q], q, total: questions.length }),
        escapeBlock(clip(questions[q].question, PROMPT_TEXT)),
        answer ? `✅ **${escapeInline(clip(values, ANSWER_TEXT))}**` : '🚫 **Dismissed**',
        `<sub>${answer ? 'Answered' : 'Dismissed'}${by ? ` by \`@${by}\`` : ''}</sub>`,
      ].join('\n\n');
    },

    closedPageComment({ call, q }: { call: ChannelQuestionCall; q: number }): string {
      return `${continuedHeading(call.input.questions[q])}: this question is closed.`;
    },
  };
}

function heading({
  escapeInline,
  item,
  q,
  total,
}: {
  escapeInline: EscapeText;
  item: QuestionItem;
  q: number;
  total: number;
}): string {
  const header = escapeInline(item.header).replaceAll('#', '\\#');

  return `### ${header}${total > 1 ? ` · Question ${q + 1} of ${total}` : ''}`;
}

function optionLine({
  escapeInline,
  index,
  option,
}: {
  escapeInline: EscapeText;
  index: number;
  option: QuestionOption;
}): string {
  const description = option.description ? ` — ${escapeInline(option.description)}` : '';

  return `${index + 1}. **${escapeInline(option.label)}**${description}`;
}

function pack({
  blocks,
  first,
  limit,
  next,
}: {
  blocks: Block[];
  first: string;
  limit: number;
  next: string;
}): string[] {
  const pages: string[] = [];
  const size = limit - next.length - 2;

  let page = first;

  blocks.forEach(({ separator, text }) => {
    chunks({ size, text }).forEach((chunk, index) => {
      const addition = `${index === 0 ? separator : ''}${chunk}`;

      if (page.length + addition.length <= limit) {
        page += addition;

        return;
      }

      pages.push(page);
      page = `${next}\n\n${chunk}`;
    });
  });

  pages.push(page);

  return pages;
}

function chunks({ size, text }: { size: number; text: string }): string[] {
  const parts: string[] = [];

  let rest = text;

  while (rest.length > size) {
    let end = size;

    if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--;

    if (trailingBackslashes(rest.slice(0, end)) % 2 === 1) end--;

    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }

  parts.push(rest);

  return parts;
}

function trailingBackslashes(value: string): number {
  return /\\*$/.exec(value)![0].length;
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;

  const part = value.slice(0, max - 1);

  return `${/[\uD800-\uDBFF]$/.test(part) ? part.slice(0, -1) : part}…`;
}
