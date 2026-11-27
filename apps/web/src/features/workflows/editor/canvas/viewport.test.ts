import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../../test/memory-storage';
import {
  bringIntoView,
  initialViewport,
  readViewport,
  viewportStorage,
  writeViewport,
} from './viewport';

const size = { width: 1000, height: 600 };

function throwingStorage(): Storage {
  const fail = () => {
    throw new Error('storage unavailable');
  };
  return { getItem: fail, setItem: fail } as unknown as Storage;
}

describe('stored viewport', () => {
  it('round-trips a viewport per workflow', () => {
    const storage = memoryStorage();
    writeViewport(storage, 'workflow-1', { x: 10, y: 20, zoom: 0.8 });
    expect(readViewport(storage, 'workflow-1')).toEqual({ x: 10, y: 20, zoom: 0.8 });
    expect(readViewport(storage, 'workflow-2')).toBeNull();
    expect(storage.getItem('wira.viewport.workflow-1')).not.toBeNull();
  });

  it('ignores corrupt values', () => {
    const storage = memoryStorage();
    storage.setItem('wira.viewport.broken', '{nope');
    storage.setItem('wira.viewport.shape', JSON.stringify({ x: 1, y: 2, zoom: 0 }));
    expect(readViewport(storage, 'broken')).toBeNull();
    expect(readViewport(storage, 'shape')).toBeNull();
  });

  it('ignores values with missing fields', () => {
    const storage = memoryStorage();
    storage.setItem('wira.viewport.partial', JSON.stringify({ x: 1, y: 2 }));
    expect(readViewport(storage, 'partial')).toBeNull();
  });

  it('survives a storage that throws', () => {
    const storage = throwingStorage();
    expect(() => writeViewport(storage, 'workflow-1', { x: 1, y: 2, zoom: 1 })).not.toThrow();
    expect(readViewport(storage, 'workflow-1')).toBeNull();
  });

  it('treats missing storage as empty and unwritable', () => {
    expect(readViewport(null, 'workflow-1')).toBeNull();
    expect(() => writeViewport(null, 'workflow-1', { x: 1, y: 2, zoom: 1 })).not.toThrow();
  });
});

describe('viewportStorage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns null when reading window.localStorage throws', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    expect(viewportStorage()).toBeNull();
  });

  it('returns the storage when it is available', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    expect(viewportStorage()).toBe(storage);
  });
});

describe('initialViewport', () => {
  it('anchors a small graph left at full zoom, centred vertically', () => {
    expect(initialViewport({ x: 0, y: 0, width: 228, height: 60 }, size)).toEqual({
      x: 96,
      y: 270,
      zoom: 1,
    });
  });

  it('zooms out to fit a wide graph', () => {
    expect(initialViewport({ x: 0, y: 0, width: 1616, height: 60 }, size)).toEqual({
      x: 96,
      y: 285,
      zoom: 0.5,
    });
  });

  it('offsets by the bounds origin, scaled by the zoom', () => {
    expect(initialViewport({ x: 100, y: 200, width: 228, height: 60 }, size)).toEqual({
      x: -4,
      y: 70,
      zoom: 1,
    });
    expect(initialViewport({ x: 100, y: 200, width: 1616, height: 60 }, size)).toEqual({
      x: 46,
      y: 185,
      zoom: 0.5,
    });
  });

  it('never zooms out past 25%', () => {
    expect(initialViewport({ x: 0, y: 0, width: 20000, height: 60 }, size).zoom).toBe(0.25);
  });
});

describe('bringIntoView', () => {
  const viewport = { x: 0, y: 0, zoom: 1 };

  it('leaves a visible node alone', () => {
    expect(bringIntoView({ x: 100, y: 100 }, viewport, size)).toBeNull();
  });

  it('centres a node that is off screen', () => {
    expect(bringIntoView({ x: 2000, y: 0 }, viewport, size)).toEqual({
      x: -1614,
      y: 270,
      zoom: 1,
    });
  });

  it('centres a node that is only partly visible', () => {
    // Right edge at 900 + 228 = 1128 px, beyond the 1000 px canvas.
    expect(bringIntoView({ x: 900, y: 100 }, viewport, size)).toEqual({
      x: -514,
      y: 170,
      zoom: 1,
    });
  });

  it('centres a node inside the padding strip', () => {
    // Left edge at 40 px is inside the 48 px padding.
    expect(bringIntoView({ x: 40, y: 100 }, viewport, size)?.zoom).toBe(1);
  });

  it('accounts for pan and zoom', () => {
    const zoomed = { x: -200, y: 50, zoom: 0.5 };
    // Left edge at 600 * 0.5 - 200 = 100 px, fully visible.
    expect(bringIntoView({ x: 600, y: 100 }, zoomed, size)).toBeNull();
    // Left edge at 2100 * 0.5 - 200 = 850 px, right edge at 964 px: beyond 1000 - 48 px.
    expect(bringIntoView({ x: 2100, y: 100 }, zoomed, size)).toEqual({
      x: 500 - (2100 + 114) * 0.5,
      y: 300 - (100 + 30) * 0.5,
      zoom: 0.5,
    });
  });
});
