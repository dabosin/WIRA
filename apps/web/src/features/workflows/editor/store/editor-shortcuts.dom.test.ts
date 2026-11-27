// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isTextInput } from './editor-shortcuts';

describe('isTextInput', () => {
  it('is true for inputs, textareas and selects', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isTextInput(document.createElement(tag))).toBe(true);
    }
  });

  it('is true for a contenteditable element', () => {
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    expect(isTextInput(editable)).toBe(true);
  });

  it('is false for other elements and for null', () => {
    expect(isTextInput(document.createElement('div'))).toBe(false);
    expect(isTextInput(document.createElement('button'))).toBe(false);
    expect(isTextInput(null)).toBe(false);
  });
});
