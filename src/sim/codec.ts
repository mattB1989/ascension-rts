// A save as text: everything structured clone keeps in a world (typed arrays, Maps, Sets, infinities, and
// two fields sharing one array) survives. Used to hand a running game to the tools (tools/inspect.ts).

const ARRAYS = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array } as const;
type ArrayName = keyof typeof ARRAYS;

declare function btoa(s: string): string;
declare function atob(s: string): string;

/** Every object once, by number; a value is a plain JSON value, [number] for an object, or a tagged number. */
type Node = { o: Record<string, unknown> } | { a: unknown[] } | { m: Array<[unknown, unknown]> } | { s: unknown[] } | { t: ArrayName; b: string };

export function encode(root: unknown): string {
  const ids = new Map<object, number>();
  const nodes: Node[] = [];
  const todo: Array<[object, number]> = [];
  const put = (v: unknown): unknown => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { n: String(v) };
    if (typeof v !== 'object' || v === null) return v;
    let id = ids.get(v);
    if (id === undefined) {
      ids.set(v, (id = ids.size));
      todo.push([v, id]);
    }
    return [id];
  };
  put(root);
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [v, id] = next;
    if (ArrayBuffer.isView(v)) {
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      let s = '';
      for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
      nodes[id] = { t: v.constructor.name as ArrayName, b: btoa(s) };
    } else if (Array.isArray(v)) nodes[id] = { a: v.map((x) => (x === undefined ? null : put(x))) };
    else if (v instanceof Map) nodes[id] = { m: [...v].map(([k, x]) => [put(k), put(x)]) };
    else if (v instanceof Set) nodes[id] = { s: [...v].map(put) };
    else {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = put(x);
      nodes[id] = { o };
    }
  }
  return JSON.stringify(nodes);
}

export function decode(text: string): unknown {
  const nodes = JSON.parse(text) as Node[];
  const made = nodes.map((n): unknown => {
    if ('t' in n) {
      const s = atob(n.b);
      const bytes = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
      if (!ARRAYS[n.t]) throw new Error(`Unknown array type ${n.t}`);
      return new ARRAYS[n.t](bytes.buffer);
    }
    return 'a' in n ? [] : 'm' in n ? new Map() : 's' in n ? new Set() : {};
  });
  const get = (v: unknown): unknown => (Array.isArray(v) ? made[v[0] as number] : typeof v === 'object' && v !== null ? Number((v as { n: string }).n) : v);
  nodes.forEach((n, i) => {
    if ('a' in n) for (const x of n.a) (made[i] as unknown[]).push(get(x));
    else if ('m' in n) for (const [k, x] of n.m) (made[i] as Map<unknown, unknown>).set(get(k), get(x));
    else if ('s' in n) for (const x of n.s) (made[i] as Set<unknown>).add(get(x));
    else if ('o' in n) for (const [k, x] of Object.entries(n.o)) (made[i] as Record<string, unknown>)[k] = get(x);
  });
  return made[0];
}
