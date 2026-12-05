'use client';

import { Component, type ReactNode, Suspense, useEffect, useState } from 'react';

import { type FileViewer, matchFileViewer, type PanelFile } from './file-viewers.js';
import { ViewerDownload, ViewerLoading, ViewerNotice } from './viewers/notice.js';

const HEAD_BYTES = 4096;

const CANT_SHOW = "This file can't be shown. Download it to open it.";

class ViewerBoundary extends Component<{ children: ReactNode; file: PanelFile }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? (
      <ViewerNotice action={<ViewerDownload file={this.props.file} />}>{CANT_SHOW}</ViewerNotice>
    ) : (
      this.props.children
    );
  }
}

function useProblem(file: PanelFile, viewer: FileViewer | undefined) {
  const [state, setState] = useState<{ blob: Blob; problem?: string }>();
  const check = viewer?.problem;

  useEffect(() => {
    if (!check) return;

    let active = true;

    void file.blob
      .slice(0, HEAD_BYTES)
      .arrayBuffer()
      .then((buffer) => check(new Uint8Array(buffer), file))
      .then((problem) => {
        if (active) setState({ blob: file.blob, problem });
      })
      .catch(() => {
        if (active) setState({ blob: file.blob, problem: CANT_SHOW });
      });

    return () => {
      active = false;
    };
  }, [check, file]);

  if (!check) return { checked: true };

  return state?.blob === file.blob ? { checked: true, problem: state.problem } : { checked: false };
}

/**
 * Shows a file with the first viewer that takes its media type, after that viewer's `problem`
 * check passes. A file no viewer takes, or one the check refuses, gets a notice instead.
 */
export function FileView({ file, viewers }: { file: PanelFile; viewers: readonly FileViewer[] }) {
  const viewer = matchFileViewer(viewers, file.mediaType);
  const { checked, problem } = useProblem(file, viewer);

  if (!viewer) {
    return (
      <ViewerNotice action={<ViewerDownload file={file} />}>
        There&apos;s no preview for this file type. Download it to open it.
      </ViewerNotice>
    );
  }

  if (!checked) return <ViewerLoading />;

  if (problem) {
    return <ViewerNotice action={<ViewerDownload file={file} />}>{problem}</ViewerNotice>;
  }

  const View = viewer.component;

  return (
    <ViewerBoundary file={file} key={file.url}>
      <Suspense fallback={<ViewerLoading />}>
        <View caps={viewer.caps ?? {}} file={file} />
      </Suspense>
    </ViewerBoundary>
  );
}
