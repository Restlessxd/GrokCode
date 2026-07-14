/**
 * Track open GrokCode proposed diffs for Accept / Reject / per-hunk apply.
 */

export interface PendingDiff {
  relPath: string;
  absPath?: string;
  original: string;
  proposed: string;
  languageId?: string;
  createdAt: number;
}

/** rel (forward slashes) → pending proposal */
const pending = new Map<string, PendingDiff>();

export function setPendingDiff(d: PendingDiff): void {
  const rel = d.relPath.replace(/\\/g, "/");
  pending.set(rel, { ...d, relPath: rel });
}

export function getPendingDiff(relPath: string): PendingDiff | undefined {
  return pending.get(relPath.replace(/\\/g, "/"));
}

export function clearPendingDiff(relPath: string): void {
  pending.delete(relPath.replace(/\\/g, "/"));
}

export function listPendingDiffs(): PendingDiff[] {
  return [...pending.values()];
}

export interface LineHunk {
  /** 0-based start in original */
  originalStart: number;
  originalCount: number;
  /** 0-based start in proposed */
  proposedStart: number;
  proposedCount: number;
  /** 1-based line in proposed for CodeLens */
  lensLine: number;
}

/**
 * Naive consecutive-change hunks between original and proposed (line-based).
 */
export function computeLineHunks(
  original: string,
  proposed: string
): LineHunk[] {
  const a = original.replace(/\r\n/g, "\n").split("\n");
  const b = proposed.replace(/\r\n/g, "\n").split("\n");
  // Myers-lite: walk with simple LCS via two-pointer for identical prefixes/suffixes
  // then split middle into change blocks using diff matching
  const hunks: LineHunk[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    // Skip equal run
    while (i < a.length && j < b.length && a[i] === b[j]) {
      i += 1;
      j += 1;
    }
    if (i >= a.length && j >= b.length) {
      break;
    }
    const oStart = i;
    const pStart = j;
    // Advance until we find a resync window of 2 equal lines or end
    let advanced = false;
    while (i < a.length || j < b.length) {
      // Try to resync
      if (i < a.length && j < b.length && a[i] === b[j]) {
        // peek next
        if (
          i + 1 >= a.length ||
          j + 1 >= b.length ||
          a[i + 1] === b[j + 1] ||
          a[i] === b[j]
        ) {
          // single equal line is enough if both sides matched
          if (i > oStart || j > pStart) {
            // don't include this equal line in hunk
            break;
          }
        }
      }
      // Prefer consuming deletions then insertions when both differ
      if (i < a.length && j < b.length && a[i] !== b[j]) {
        // Look ahead for a[i] in b or b[j] in a within window
        const win = 40;
        let foundInB = -1;
        let foundInA = -1;
        for (let k = j; k < Math.min(b.length, j + win); k++) {
          if (b[k] === a[i]) {
            foundInB = k;
            break;
          }
        }
        for (let k = i; k < Math.min(a.length, i + win); k++) {
          if (a[k] === b[j]) {
            foundInA = k;
            break;
          }
        }
        if (foundInB >= 0 && (foundInA < 0 || foundInB - j <= foundInA - i)) {
          // insertions in b before match
          j = foundInB;
          advanced = true;
          break;
        }
        if (foundInA >= 0) {
          i = foundInA;
          advanced = true;
          break;
        }
        i += 1;
        j += 1;
        advanced = true;
        continue;
      }
      if (i < a.length && j >= b.length) {
        i += 1;
        advanced = true;
        continue;
      }
      if (j < b.length && i >= a.length) {
        j += 1;
        advanced = true;
        continue;
      }
      if (!advanced) {
        i += 1;
        j += 1;
      }
      advanced = false;
    }
    const oCount = i - oStart;
    const pCount = j - pStart;
    if (oCount > 0 || pCount > 0) {
      hunks.push({
        originalStart: oStart,
        originalCount: oCount,
        proposedStart: pStart,
        proposedCount: pCount,
        lensLine: pStart + 1, // 1-based for CodeLens
      });
    }
    if (i >= a.length && j >= b.length) {
      break;
    }
    // safety: ensure progress
    if (oCount === 0 && pCount === 0) {
      i += 1;
      j += 1;
    }
  }
  return hunks;
}

/**
 * Apply a single hunk: replace original[oStart:oStart+oCount] with proposed[pStart:pStart+pCount].
 */
export function applyHunkToText(
  original: string,
  proposed: string,
  hunk: LineHunk
): string {
  const a = original.replace(/\r\n/g, "\n").split("\n");
  const b = proposed.replace(/\r\n/g, "\n").split("\n");
  const next = [
    ...a.slice(0, hunk.originalStart),
    ...b.slice(hunk.proposedStart, hunk.proposedStart + hunk.proposedCount),
    ...a.slice(hunk.originalStart + hunk.originalCount),
  ];
  return next.join("\n");
}
