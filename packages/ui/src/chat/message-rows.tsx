import { Component, type ReactNode, type RefObject } from 'react';

interface MessageRowsProps {
  children: ReactNode[];
  contentRef: RefObject<HTMLElement | null>;
  scrollerRef: RefObject<HTMLElement | null>;
  start: number;
}

type Held = { row: Element; top: number; above: number } | null;

/**
 * A thread's rows, without the oldest `start` that aren't drawn yet. What the person is reading
 * stays put when older rows are drawn above it, in browsers without scroll anchoring and at the
 * very top, where no browser anchors. The space reserved below a sent message is kept too.
 */
export class MessageRows extends Component<MessageRowsProps> {
  override getSnapshotBeforeUpdate(before: MessageRowsProps): Held {
    const row = this.props.contentRef.current?.firstElementChild;

    if (!row || before.start <= this.props.start) return null;

    return { row, ...this.place(row) };
  }

  override componentDidUpdate(_: MessageRowsProps, __: unknown, held: Held) {
    const scroller = this.props.scrollerRef.current;
    const content = this.props.contentRef.current;

    if (!scroller || !content || !held?.row.isConnected) return;

    const reserved = parseFloat(content.style.minHeight);

    if (reserved) {
      content.style.minHeight = `${reserved + this.place(held.row).above - held.above}px`;
    }

    const moved = this.place(held.row).top - held.top;

    if (Math.abs(moved) >= 1) scroller.scrollTop += moved;
  }

  private place(row: Element) {
    const { top } = row.getBoundingClientRect();

    return { top, above: top - (this.props.contentRef.current?.getBoundingClientRect().top ?? 0) };
  }

  override render() {
    return this.props.children.slice(this.props.start);
  }
}
