import { Component, type ReactNode } from 'react';
import { Button } from './controls.tsx';

/** If one page breaks, the menu still works and the person can go on. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <div role="alert" className="py-10">
        <h1 className="text-3xl">This page could not be shown</h1>
        <p className="mt-2 mb-5 text-muted">The records are safe, and Clio keeps working. Load the page again, or open another one from the menu.</p>
        <Button onClick={() => window.location.reload()}>Load again</Button>
      </div>
    );
  }
}
