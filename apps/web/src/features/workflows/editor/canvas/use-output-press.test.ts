// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { findOutputHandle, isClick } from './use-output-press';

function handleIn(
  root: HTMLElement,
  attributes: Record<string, string>,
  kind: 'source' | 'target' = 'source',
): HTMLElement {
  const element = document.createElement('div');
  element.className = `react-flow__handle ${kind}`;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  root.append(element);
  return element;
}

describe('findOutputHandle', () => {
  it('finds the handle with the given id on the given node', () => {
    const root = document.createElement('div');
    const wanted = handleIn(root, { 'data-nodeid': 'condition', 'data-handleid': 'true' });
    handleIn(root, { 'data-nodeid': 'condition', 'data-handleid': 'false' });
    handleIn(root, { 'data-nodeid': 'other', 'data-handleid': 'true' });

    expect(findOutputHandle(root, { sourceId: 'condition', sourceHandle: 'true' })).toBe(wanted);
  });

  it('finds the only handle of a node that has no handle id', () => {
    const root = document.createElement('div');
    const wanted = handleIn(root, { 'data-nodeid': 'delay' });
    handleIn(root, { 'data-nodeid': 'delay', 'data-handleid': 'true' });

    expect(findOutputHandle(root, { sourceId: 'delay' })).toBe(wanted);
  });

  it('ignores target handles', () => {
    const root = document.createElement('div');
    handleIn(root, { 'data-nodeid': 'delay' }, 'target');

    expect(findOutputHandle(root, { sourceId: 'delay' })).toBeNull();
  });

  it('looks only inside the given root', () => {
    const mine = document.createElement('div');
    const theirs = document.createElement('div');
    handleIn(theirs, { 'data-nodeid': 'delay' });

    expect(findOutputHandle(mine, { sourceId: 'delay' })).toBeNull();
  });

  it('copes with ids that would break a selector', () => {
    const root = document.createElement('div');
    const wanted = handleIn(root, { 'data-nodeid': 'we"ird\\id' });

    expect(findOutputHandle(root, { sourceId: 'we"ird\\id' })).toBe(wanted);
  });
});

describe('isClick', () => {
  it('treats a press with no recorded start as a click', () => {
    expect(isClick(null, { x: 10, y: 10 })).toBe(true);
  });

  it('allows a little pointer jitter', () => {
    expect(isClick({ x: 10, y: 10 }, { x: 12, y: 12 })).toBe(true);
    expect(isClick({ x: 0, y: 0 }, { x: 4, y: 0 })).toBe(true);
  });

  it('treats real movement as a drag, in any direction', () => {
    expect(isClick({ x: 0, y: 0 }, { x: 5, y: 0 })).toBe(false);
    expect(isClick({ x: 0, y: 0 }, { x: 0, y: -30 })).toBe(false);
  });
});
