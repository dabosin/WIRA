// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EdgeLabel } from './edge-label';

afterEach(cleanup);

describe('EdgeLabel', () => {
  it('centres the text on the given point in a pill with a background', () => {
    render(<EdgeLabel text="True" x={120} y={48} />);

    const label = screen.getByText('True');
    expect(label.style.transform).toBe('translate(-50%, -50%) translate(120px, 48px)');
    expect(label.className).toContain('bg-surface-raised');
    expect(label.className).toContain('rounded-full');
  });

  it('lets clicks through to the edge underneath', () => {
    render(<EdgeLabel text="False" x={0} y={0} />);

    expect(screen.getByText('False').className).toContain('pointer-events-none');
  });
});
