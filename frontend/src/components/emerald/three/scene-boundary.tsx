'use client';

import { Component, type ReactNode } from 'react';

/**
 * Keeps a failed 3D stage (no WebGL context, a texture that will not load) from taking the page
 * down: the stage disappears and the photographs under it stay, as if it had never been asked for.
 */
export class SceneBoundary extends Component<{ children: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
