import { Output } from 'ai';

/**
 * Keeps an output's response format and final check but leaves partial replies as text. The AI SDK
 * otherwise parses the whole reply again on every streamed delta, and no route reads the result.
 */
export function withTextPartials(output: Output.Output): Output.Output {
  return { ...output, parsePartialOutput: Output.text().parsePartialOutput };
}
