// A save as bytes, to send to another device or keep as a file: like codec.ts (same objects, Maps,
// Sets, infinities, shared arrays), but typed arrays go in as they are, so a big map packs quickly.
//
//   "ASC1" | length of the JSON part (uint32) | JSON part | bytes of every typed array, 8-aligned

const ARRAYS = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array } as const;
type ArrayName = keyof typeof ARRAYS;
const MAGIC = [0x41, 0x53, 0x43, 0x31];

declare class TextEncoder { encode(s: string): Uint8Array }
declare class TextDecoder { decode(b: Uint8Array): string }

type Node = { o: Array<[string, unknown]> } | { a: unknown[] } | { m: Array<[unknown, unknown]> } | { s: unknown[] } | { t: ArrayName; at: number; n: number };
const pad = (n: number) => (n + 7) & ~7;

export function pack(root: object): Uint8Array<ArrayBuffer> {
  const ids = new Map<object, number>();
  const nodes: Node[] = [];
  const todo: Array<[object, number]> = [];
  const raw: Array<[Uint8Array, number]> = [];
  let size = 0;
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
      nodes[id] = { t: v.constructor.name as ArrayName, at: size, n: bytes.length };
      raw.push([bytes, size]);
      size += pad(bytes.length);
    } else if (Array.isArray(v)) nodes[id] = { a: v.map((x) => (x === undefined ? null : put(x))) };
    else if (v instanceof Map) nodes[id] = { m: [...v].map(([k, x]) => [put(k), put(x)]) };
    else if (v instanceof Set) nodes[id] = { s: [...v].map(put) };
    else nodes[id] = { o: Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, put(x)]) };
  }
  const head = new TextEncoder().encode(JSON.stringify(nodes));
  const start = pad(8 + head.length);
  const out = new Uint8Array(start + size);
  out.set(MAGIC);
  new DataView(out.buffer).setUint32(4, head.length, true);
  out.set(head, 8);
  for (const [bytes, at] of raw) out.set(bytes, start + at);
  return out;
}

export function unpack(data: Uint8Array): unknown {
  if (MAGIC.some((b, i) => data[i] !== b)) throw new Error('This is not an Ascension save');
  const length = new DataView(data.buffer, data.byteOffset).getUint32(4, true);
  const nodes = JSON.parse(new TextDecoder().decode(data.subarray(8, 8 + length))) as Node[];
  const start = pad(8 + length);
  const made = nodes.map((n): unknown => {
    if ('t' in n) {
      if (!Object.hasOwn(ARRAYS, n.t)) throw new Error(`Unknown array type ${n.t}`);
      const bytes = data.slice(start + n.at, start + n.at + n.n);
      if (bytes.length !== n.n) throw new Error('The save is cut short');
      return new ARRAYS[n.t](bytes.buffer as ArrayBuffer);
    }
    return 'a' in n ? [] : 'm' in n ? new Map() : 's' in n ? new Set() : {};
  });
  const get = (v: unknown): unknown => (Array.isArray(v) ? made[v[0] as number] : typeof v === 'object' && v !== null ? Number((v as { n: string }).n) : v);
  nodes.forEach((n, i) => {
    if ('a' in n) for (const x of n.a) (made[i] as unknown[]).push(get(x));
    else if ('m' in n) for (const [k, x] of n.m) (made[i] as Map<unknown, unknown>).set(get(k), get(x));
    else if ('s' in n) for (const x of n.s) (made[i] as Set<unknown>).add(get(x));
    else if ('o' in n) for (const [k, x] of n.o) if (k !== '__proto__') (made[i] as Record<string, unknown>)[k] = get(x);
  });
  return made[0];
}
