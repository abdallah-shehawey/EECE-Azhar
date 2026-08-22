/**
 * An in-memory stand-in for the Firestore Admin SDK, big enough to run this
 * repo's route handlers unchanged.
 *
 * Why not the emulator: the rules suite (tests/rules.test.ts) covers what the
 * RULES allow. This covers what the ROUTES do — and the routes are the only
 * thing enforcing auto-approve, cohort locking and the one-project rule, since
 * they write with the Admin SDK and the rules never see them. Those branches
 * need to be tested somewhere that runs in CI without a 130 MB Java download.
 *
 * Deliberately narrow: it implements exactly the surface lib/ and app/api/ use
 * (==, array-contains, limit, select, count, batch, transactions, subcollections, the two
 * FieldValue sentinels) and throws on anything else, so a route that starts
 * relying on a new Firestore feature fails loudly here rather than passing
 * against a fake that quietly guessed.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export const DELETE_SENTINEL = Symbol("FieldValue.delete");

export interface IncrementSentinel {
  __increment: number;
}

function isIncrement(v: unknown): v is IncrementSentinel {
  return !!v && typeof v === "object" && typeof (v as IncrementSentinel).__increment === "number";
}

/** The FieldValue namespace the fake understands. Tests hand this to
 *  vi.mock("firebase-admin/firestore"). */
export const FakeFieldValue = {
  delete: () => DELETE_SENTINEL,
  increment: (n: number) => ({ __increment: n }),
};

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

let autoId = 0;
function nextId(): string {
  autoId += 1;
  return `auto-${autoId.toString().padStart(6, "0")}`;
}

type Doc = Record<string, any>;

/** Collections are flat, keyed by their full path — "students",
 * "projectAudit/abc/entries" — which is all subcollections need to be. */
type Store = Map<string, Map<string, Doc>>;

function col(store: Store, path: string): Map<string, Doc> {
  let m = store.get(path);
  if (!m) {
    m = new Map();
    store.set(path, m);
  }
  return m;
}

function readPath(doc: Doc, field: string): unknown {
  return field.split(".").reduce<any>((acc, part) => (acc == null ? acc : acc[part]), doc);
}

function applyUpdate(target: Doc, patch: Doc): void {
  for (const [key, value] of Object.entries(patch)) {
    if (value === DELETE_SENTINEL) {
      delete target[key];
    } else if (isIncrement(value)) {
      target[key] = (typeof target[key] === "number" ? target[key] : 0) + value.__increment;
    } else if (value !== undefined) {
      // ignoreUndefinedProperties: true, same as lib/firebase/admin.ts
      target[key] = clone(value);
    }
  }
}

class FakeSnapshot {
  constructor(
    public readonly id: string,
    private readonly doc: Doc | undefined,
    public readonly ref: FakeDocRef
  ) {}
  get exists(): boolean {
    return this.doc !== undefined;
  }
  data(): Doc | undefined {
    return this.doc === undefined ? undefined : clone(this.doc);
  }
}

type Filter = [string, string, unknown];
type Order = [string, "asc" | "desc"];

class FakeQuery {
  constructor(
    protected store: Store,
    protected path: string,
    protected filters: Filter[] = [],
    protected lim = 0,
    protected orders: Order[] = [],
    /** Set by .select(): the only fields get() will hand back. */
    protected fields: string[] | null = null
  ) {}

  where(field: string, op: string, value: unknown): FakeQuery {
    if (op !== "==" && op !== "array-contains" && op !== "<") {
      throw new Error(`fake-firestore: unsupported operator "${op}" — add it deliberately`);
    }
    return new FakeQuery(this.store, this.path, [...this.filters, [field, op, value]], this.lim, this.orders, this.fields);
  }

  limit(n: number): FakeQuery {
    return new FakeQuery(this.store, this.path, this.filters, n, this.orders, this.fields);
  }

  /** A projection — `.select("gender", "classYear")` narrows the FIELDS each
   *  document returns, never which documents come back. discoverAllScopes()
   *  uses it to sweep both collections cheaply. Implemented as a real
   *  projection rather than a no-op so a caller that reads a field it did not
   *  ask for fails here, the way it would against Firestore. */
  select(...fields: string[]): FakeQuery {
    return new FakeQuery(this.store, this.path, this.filters, this.lim, this.orders, fields);
  }

  /** The aggregation query — `.count().get()`, whose result is read through
   *  `.data().count` rather than being a plain number. */
  count(): { get: () => Promise<{ data: () => { count: number } }> } {
    return {
      get: async () => {
        const { size } = await this.get();
        return { data: () => ({ count: size }) };
      },
    };
  }

  /** Real Firestore refuses an orderBy whose field is missing from a document;
   *  the publish pipeline relies on that (`sortOrder`), so a fixture that
   *  forgets the field should fail loudly here rather than silently reorder. */
  orderBy(field: string, dir: "asc" | "desc" = "asc"): FakeQuery {
    return new FakeQuery(this.store, this.path, this.filters, this.lim, [...this.orders, [field, dir]], this.fields);
  }

  async get(): Promise<{ empty: boolean; size: number; docs: FakeSnapshot[] }> {
    let rows = [...col(this.store, this.path).entries()];
    for (const [field, op, value] of this.filters) {
      rows = rows.filter(([, doc]) => {
        const actual = readPath(doc, field);
        if (op === "==") return actual === value;
        if (op === "<") {
          // Firestore compares timestamps, not the JS objects they arrive as —
          // and `clone()` has already turned any stored Date into its ISO
          // string, so normalise both sides to a number before comparing.
          const ms = (v: unknown) =>
            v instanceof Date ? v.getTime() : typeof v === "string" ? Date.parse(v) : Number(v);
          const a = ms(actual);
          const b = ms(value);
          return Number.isFinite(a) && Number.isFinite(b) && a < b;
        }
        return Array.isArray(actual) && actual.includes(value);
      });
    }
    for (const [field, dir] of [...this.orders].reverse()) {
      rows = rows.filter(([id, doc]) => {
        if (readPath(doc, field) !== undefined) return true;
        throw new Error(`fake-firestore: ${this.path}/${id} has no "${field}" to orderBy`);
      });
      rows.sort(([, a], [, b]) => {
        const x = readPath(a, field) as never;
        const y = readPath(b, field) as never;
        const cmp = x < y ? -1 : x > y ? 1 : 0;
        return dir === "desc" ? -cmp : cmp;
      });
    }
    if (this.lim > 0) rows = rows.slice(0, this.lim);
    // A .select() projection really does drop the other fields, so a caller
    // that reads one it did not ask for gets undefined here exactly as it
    // would from Firestore.
    if (this.fields) {
      const keep = this.fields;
      rows = rows.map(([id, doc]) => [
        id,
        Object.fromEntries(keep.filter((f) => f in doc).map((f) => [f, doc[f]])),
      ]);
    }
    const docs = rows.map(([id, doc]) => new FakeSnapshot(id, doc, new FakeDocRef(this.store, this.path, id)));
    return { empty: docs.length === 0, size: docs.length, docs };
  }
}

class FakeCollectionRef extends FakeQuery {
  doc(id?: string): FakeDocRef {
    return new FakeDocRef(this.store, this.path, id ?? nextId());
  }
  async add(data: Doc): Promise<FakeDocRef> {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
}

export class FakeDocRef {
  constructor(
    private store: Store,
    private path: string,
    public readonly id: string
  ) {}

  get _path(): string {
    return `${this.path}/${this.id}`;
  }

  collection(name: string): FakeCollectionRef {
    return new FakeCollectionRef(this.store, `${this.path}/${this.id}/${name}`);
  }

  async get(): Promise<FakeSnapshot> {
    return new FakeSnapshot(this.id, col(this.store, this.path).get(this.id), this);
  }

  async set(data: Doc, opts?: { merge?: boolean }): Promise<void> {
    const map = col(this.store, this.path);
    if (opts?.merge) {
      const existing = map.get(this.id) ?? {};
      applyUpdate(existing, data);
      map.set(this.id, existing);
      return;
    }
    const fresh: Doc = {};
    applyUpdate(fresh, data);
    map.set(this.id, fresh);
  }

  async update(data: Doc): Promise<void> {
    const map = col(this.store, this.path);
    const existing = map.get(this.id);
    if (!existing) throw new Error(`fake-firestore: update on missing document ${this._path}`);
    applyUpdate(existing, data);
  }

  async delete(): Promise<void> {
    col(this.store, this.path).delete(this.id);
  }
}

type BatchOp = () => Promise<void>;

class FakeBatch {
  private ops: BatchOp[] = [];
  set(ref: FakeDocRef, data: Doc, opts?: { merge?: boolean }) {
    this.ops.push(() => ref.set(data, opts));
    return this;
  }
  update(ref: FakeDocRef, data: Doc) {
    this.ops.push(() => ref.update(data));
    return this;
  }
  delete(ref: FakeDocRef) {
    this.ops.push(() => ref.delete());
    return this;
  }
  async commit(): Promise<void> {
    // Real batches are atomic; the fake applies in order and lets the first
    // failure propagate, which is what the routes' error paths expect.
    for (const op of this.ops) await op();
    this.ops = [];
  }
}

export class FakeFirestore {
  private store: Store = new Map();

  collection(path: string): FakeCollectionRef {
    return new FakeCollectionRef(this.store, path);
  }

  batch(): FakeBatch {
    return new FakeBatch();
  }

  /** No isolation and no retries — every caller here reads then writes within
   * one tick, so a serialized run is indistinguishable. */
  async runTransaction<T>(fn: (tx: {
    get: (ref: FakeDocRef) => Promise<FakeSnapshot>;
    set: (ref: FakeDocRef, data: Doc, opts?: { merge?: boolean }) => void;
    update: (ref: FakeDocRef, data: Doc) => void;
  }) => Promise<T>): Promise<T> {
    const pending: BatchOp[] = [];
    const result = await fn({
      get: (ref) => ref.get(),
      set: (ref, data, opts) => void pending.push(() => ref.set(data, opts)),
      update: (ref, data) => void pending.push(() => ref.update(data)),
    });
    for (const op of pending) await op();
    return result;
  }

  settings(): void {
    /* no-op */
  }

  /* ── test helpers ─────────────────────────────────────────────────── */

  /** Seed or overwrite a document. */
  seed(collectionPath: string, id: string, data: Doc): void {
    col(this.store, collectionPath).set(id, clone(data));
  }

  /** Read a document back, or undefined. */
  peek(collectionPath: string, id: string): Doc | undefined {
    return clone(col(this.store, collectionPath).get(id));
  }

  /** Every document in a collection, as [id, data] pairs. */
  all(collectionPath: string): [string, Doc][] {
    return [...col(this.store, collectionPath).entries()].map(([id, d]) => [id, clone(d)]);
  }

  /** The first document matching a top-level field equality. */
  find(collectionPath: string, field: string, value: unknown): [string, Doc] | undefined {
    return this.all(collectionPath).find(([, d]) => readPath(d, field) === value);
  }

  reset(): void {
    this.store = new Map();
  }
}
