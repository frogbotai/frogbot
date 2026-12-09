'use client';

import { Component, type ReactNode } from 'react';

import { ViewError } from '../states/ViewStates.js';

type ListErrorBoundaryProps = {
  children: ReactNode;
  onReset: () => void;
  onRetry: () => void;
  plural: string;
};

/**
 * Catches an error thrown while the list's table renders and shows the error block in its place,
 * so the header, tabs and toolbar stay. Retry and Reset view both clear it, then refresh the rows
 * or reset the view.
 */
export class ListErrorBoundary extends Component<ListErrorBoundaryProps, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    const { children, onReset, onRetry, plural } = this.props;

    if (!this.state.error) return children;

    return (
      <ViewError
        error={this.state.error}
        onReset={() => {
          this.setState({ error: undefined });
          onReset();
        }}
        onRetry={() => {
          this.setState({ error: undefined });
          onRetry();
        }}
        plural={plural}
      />
    );
  }
}
