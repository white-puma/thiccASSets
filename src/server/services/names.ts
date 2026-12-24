import type { ImportRemark } from '../../shared/schemas.ts';
import { splitLevels } from '../../shared/spreadsheet.ts';
import { fold } from '../../shared/text.ts';

export interface Unusable {
  remark: ImportRemark;
}
export type Found = { id: string } | Unusable;

export interface Node {
  id: string;
  parentId: string | null;
  name: string;
}

/**
 * Finds locations or categories by what a spreadsheet calls them, such as "Garage" or
 * "Home › Garage". If `create` is given, it also thinks up the ones that are missing. Those are in
 * `added`, with a parent always before what is inside it. Nothing is saved here.
 */
export class NameTree<T extends Node> {
  readonly added: T[] = [];
  private readonly byId = new Map<string, T>();
  private readonly byName = new Map<string, T[]>();
  private readonly answers = new Map<string, Found>();
  private readonly maxLevels: number;
  private readonly create: ((name: string, parent: T | undefined, levels: number) => T) | null;

  constructor(
    nodes: T[],
    maxLevels: number,
    create: ((name: string, parent: T | undefined, levels: number) => T) | null,
  ) {
    this.maxLevels = maxLevels;
    this.create = create;
    for (const node of nodes) this.put(node);
  }

  get(id: string | null): T | undefined {
    return id ? this.byId.get(id) : undefined;
  }

  /** The names from the top down to this one. */
  path(id: string | null): string[] {
    const names: string[] = [];
    for (let node = this.get(id); node; node = this.get(node.parentId)) names.unshift(node.name);
    return names;
  }

  find(text: string): Found {
    const key = fold(text);
    const answer = this.answers.get(key) ?? this.search(text);
    this.answers.set(key, answer);
    return answer;
  }

  private put(node: T): void {
    this.byId.set(node.id, node);
    const key = fold(node.name);
    this.byName.set(key, [...(this.byName.get(key) ?? []), node]);
  }

  /** Every node whose path ends in these names, or the one whose whole path they are. */
  private endingIn(names: string[]): T[] {
    const wanted = names.map(fold);
    const found = (this.byName.get(wanted.at(-1) ?? '') ?? []).filter((node) => {
      const path = this.path(node.id).map(fold);
      return wanted.every((name, i) => path[path.length - wanted.length + i] === name);
    });
    const whole = found.filter((node) => this.path(node.id).length === wanted.length);
    return whole.length === 1 ? whole : found;
  }

  private search(text: string): Found {
    const levels = splitLevels(text);
    // A name can have a "/" in it, so the text as a whole goes first.
    for (const names of [[text], levels]) {
      const [first, second] = this.endingIn(names);
      if (second) return { remark: 'several' };
      if (first) return { id: first.id };
    }
    if (!this.create || levels.length === 0) return { remark: 'unknown' };
    if (levels.some((name) => name.length > 120)) return { remark: 'tooLong' };

    // Goes up until something exists, and adds the rest below that.
    let start = levels.length - 1;
    let parent: T | undefined;
    for (; start > 0; start--) {
      const [first, second] = this.endingIn(levels.slice(0, start));
      if (second) return { remark: 'several' };
      parent = first;
      if (parent) break;
    }
    const missing = levels.slice(start);
    if (this.path(parent?.id ?? null).length + missing.length > this.maxLevels) {
      return { remark: 'unknown' };
    }
    for (const name of missing) {
      parent = this.create(name, parent, levels.length);
      this.put(parent);
      this.added.push(parent);
    }
    return parent ? { id: parent.id } : { remark: 'unknown' };
  }
}
