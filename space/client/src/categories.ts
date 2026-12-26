// Notes missing from _index.md have no category, so no category view would
// list them. Give them a group of their own. The label matches topic_map.py.
export const UNINDEXED_CATEGORY = "未分類（索引缺漏）";

type Category = { name: string; noteCount: number };

/** `categories`, plus the unindexed group when some note has no category. */
export function withUnindexed(categories: Category[], notes: { category: string | null }[]): Category[] {
  const noteCount = notes.filter((n) => n.category === null).length;
  return noteCount > 0 ? [...categories, { name: UNINDEXED_CATEGORY, noteCount }] : categories;
}
