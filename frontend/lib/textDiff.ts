// Diff teks per baris buat saran AI di Studio: penulis
// menerima/menolak per potongan (hunk), bukan terima semua
// atau tolak semua. LCS baris sederhana; naskah bab cukup
// kecil untuk ini di browser.

export interface DiffHunk {
  id: number;
  /** Baris lama yang diganti (kosong = sisipan murni). */
  before: string[];
  /** Baris baru pengganti (kosong = penghapusan murni). */
  after: string[];
  /** Indeks baris lama tempat hunk mulai. */
  atLine: number;
}

export function diffLines(before: string, after: string): DiffHunk[] {
  const a = before.split("\n");
  const b = after.split("\n");
  // Tabel LCS.
  const dp: number[][] = Array.from(
    { length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const hunks: DiffHunk[] = [];
  let i = 0;
  let j = 0;
  let current: DiffHunk | null = null;
  const flush = () => {
    if (current && (current.before.length || current.after.length)) {
      hunks.push(current);
    }
    current = null;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (
      j < b.length &&
      (i >= a.length || dp[i][j + 1] >= dp[i + 1][j])
    ) {
      current ??= { id: hunks.length, before: [], after: [], atLine: i };
      current.after.push(b[j]);
      j++;
    } else {
      current ??= { id: hunks.length, before: [], after: [], atLine: i };
      current.before.push(a[i]);
      i++;
    }
  }
  flush();
  return hunks.map((h, idx) => ({ ...h, id: idx }));
}

/** Terapkan hunk yang diterima saja; yang ditolak tetap teks lama. */
export function applyDiffHunks(
  before: string, hunks: DiffHunk[], acceptedIds: Set<number>,
): string {
  const lines = before.split("\n");
  const out: string[] = [];
  let cursor = 0;
  for (const hunk of hunks) {
    out.push(...lines.slice(cursor, hunk.atLine));
    if (acceptedIds.has(hunk.id)) {
      out.push(...hunk.after);
    } else {
      out.push(...hunk.before);
    }
    cursor = hunk.atLine + hunk.before.length;
  }
  out.push(...lines.slice(cursor));
  return out.join("\n");
}
