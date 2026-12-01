import { assetIdFromSectionKey, type FolderAssignments, type HoldingFolder } from "@/lib/holdings-folders";

/** Inclusive USD value bounds for bulk selection. An empty maximum is unlimited. */
export function parseSelectionRange(minText: string, maxText: string): { min: number; max: number } | null {
  const min = minText.trim() === "" ? 0 : Number(minText);
  const max = maxText.trim() === "" ? Infinity : Number(maxText);
  if (!Number.isFinite(min) || min < 0 || (maxText.trim() !== "" && (!Number.isFinite(max) || max < 0)) || max < min) return null;
  return { min, max };
}

/** Apply the range after the normal holdings filters, including collapsed groups. */
export function holdingsInSelectionRange<T extends { value: number }>(rows: readonly T[], range: { min: number; max: number } | null): T[] {
  if (!range) return [];
  return rows.filter((row) => Number.isFinite(row.value) && row.value >= range.min && row.value <= range.max);
}

/** Keep both staged and saved layout data consistent with an immediate deletion. */
export function removeAssetsFromLayout(
  layout: { assetOrder: number[]; sections: string[]; folders: HoldingFolder[]; assignments: FolderAssignments },
  ids: readonly number[],
) {
  const removed = new Set(ids);
  const assignments = { ...layout.assignments };
  for (const id of removed) delete assignments[id];
  return {
    assetOrder: layout.assetOrder.filter((id) => !removed.has(id)),
    sections: layout.sections.filter((key) => {
      const id = assetIdFromSectionKey(key);
      return id === null || !removed.has(id);
    }),
    folders: layout.folders.map((folder): HoldingFolder => {
      if (!folder.parentAssetId || !removed.has(folder.parentAssetId)) return folder;
      const { parentAssetId: _parentAssetId, ...root } = folder;
      return root;
    }),
    assignments,
  };
}
