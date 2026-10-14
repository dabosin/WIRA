export type FieldPath = (string | number)[];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getAtPath(root: unknown, path: readonly (string | number)[]): unknown {
  let current = root;
  for (const key of path) {
    if (Array.isArray(current)) {
      if (typeof key !== 'number') return undefined;
      current = current[key];
    } else if (isRecord(current) && Object.hasOwn(current, String(key))) {
      current = current[String(key)];
    } else {
      return undefined;
    }
  }
  return current;
}

/** Returns a copy of `root` with `value` at `path`. An `undefined` value deletes an object key. */
export function setAtPath(
  root: unknown,
  path: readonly (string | number)[],
  value: unknown,
): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;

  if (Array.isArray(root) || (typeof key === 'number' && root === undefined)) {
    const copy = Array.isArray(root) ? [...root] : [];
    const index = Number(key);
    copy[index] = setAtPath(copy[index], rest, value);
    return copy;
  }

  const base = isRecord(root) ? root : {};
  const name = String(key);
  const next = setAtPath(Object.hasOwn(base, name) ? base[name] : undefined, rest, value);
  const copy: Record<string, unknown> = { ...base };
  if (next === undefined) {
    delete copy[name];
  } else {
    // defineProperty, not assignment: a key such as '__proto__' must stay an own property.
    Object.defineProperty(copy, name, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

export function samePath(
  left: readonly (string | number)[],
  right: readonly (string | number)[],
): boolean {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

export function pathKey(path: readonly (string | number)[]): string {
  return path.join('.');
}
