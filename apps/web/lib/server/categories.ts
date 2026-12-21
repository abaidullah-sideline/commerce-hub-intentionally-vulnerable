import 'server-only';
import type { CategoryNode } from '@commerce-hub/contracts';

/** Flattens the category tree into indented select options. */
export function categoryOptions(nodes: CategoryNode[], depth = 0): { id: string; label: string }[] {
  return nodes.flatMap((n) => [{ id: n.id, label: `${'— '.repeat(depth)}${n.name}` }, ...categoryOptions(n.children, depth + 1)]);
}
