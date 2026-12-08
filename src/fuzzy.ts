/**
 * Ranks apps for /search. Every word of the query must match the app somewhere: its name best
 * (exact, then start, then anywhere, then its letters in order, as `vsc` in `vscode`, then with a
 * typo) or a command it adds (`rg`), else its description or bucket. `bucket/name` searches one bucket.
 */
import type { App } from "./apps";

interface Prepared {
  app: App;
  name: string;
  /** The name without separators, so `nodejs lts` finds `nodejs-lts`. */
  compact: string;
  description: string;
  commands: string[];
}

let prepared: { apps: App[]; list: Prepared[] } | undefined;

function prepare(apps: App[]): Prepared[] {
  if (prepared?.apps !== apps) {
    prepared = {
      apps,
      list: apps.map((app) => {
        const name = app[0].toLowerCase();
        return {
          app,
          name,
          compact: name.replace(/[-_.]/g, ""),
          description: app[3].toLowerCase(),
          commands: app[6] ? app[6].split(" ") : [],
        };
      }),
    };
  }
  return prepared.list;
}

/** How well `word` matches the app's name: 0 for not at all. */
export function nameScore(word: string, name: string, compact: string): number {
  if (name === word || compact === word) return 1000;
  if (name.startsWith(word) || compact.startsWith(word)) return 700 - name.length;
  const at = name.indexOf(word);
  if (at >= 0) return 500 - at * 4 - name.length;
  // Its letters in order, starting at the start of a word (`rg` in `ripgrep`, `vsc` in
  // `vscode`): fewer and shorter gaps score higher, and a gap may not span much.
  let best = Number.POSITIVE_INFINITY;
  for (let start = 0; start < name.length; start++) {
    if (name[start] !== word[0] || (start > 0 && !/[-_.]/.test(name[start - 1] ?? ""))) continue;
    let gaps = 0;
    let position = start;
    for (const letter of word.slice(1)) {
      const next = name.indexOf(letter, position + 1);
      if (next < 0) {
        gaps = Number.POSITIVE_INFINITY;
        break;
      }
      gaps += next - position - 1;
      position = next;
    }
    best = Math.min(best, gaps);
  }
  if (best <= word.length * 3) return Math.max(1, 300 - best * 12 - name.length);
  // A typo or two (`pyhton`, `firefxo`), in the whole name or its start.
  const allowed = word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0;
  if (!allowed) return 0;
  const whole = distance(word, compact);
  if (whole <= allowed) return Math.max(1, 400 - whole * 60 - name.length);
  const start = distance(word, compact.slice(0, word.length));
  return start <= allowed ? Math.max(1, 150 - start * 40 - name.length) : 0;
}

/** Edits (insert, delete, change, swap two neighbours) that turn `a` into `b`. */
export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows[i] = [i];
  }
  for (let j = 1; j <= b.length; j++) {
    (rows[0] as number[])[j] = j;
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const row = rows[i] as number[];
      const above = rows[i - 1] as number[];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        (above[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (above[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, ((rows[i - 2] as number[])[j - 2] as number) + 1);
      }
      row[j] = best;
    }
  }
  return (rows[a.length] as number[])[b.length] as number;
}

const STAR_WEIGHT = 30;
/**
 * The stars counted for an app without a GitHub repository: often a big app hosted elsewhere
 * (VS Code, Firefox, OpenJDK), which shouldn't sink below every small GitHub project.
 */
const UNKNOWN_STARS = 3000;

const popularity = (app: App) => Math.log10((app[7] ? app[8] : UNKNOWN_STARS) + 1);

/**
 * A word against the name, or a command the app adds (`rg` for ripgrep): the command only
 * counts when the name doesn't already match well, so `nodejs-lts-np` (which adds `node`)
 * doesn't pass `nodejs-lts` for `node`.
 */
function commandOrName(word: string, entry: Prepared): number {
  const name = nameScore(word, entry.name, entry.compact);
  return name < 500 && entry.commands.includes(word) ? 900 : name;
}

/** Apps matching `query`, best first; only bucket `only` when it is 0 or more. */
export function search(apps: App[], query: string, only: number, bucketNames: string[]): App[] {
  let words = query.toLowerCase().split(/\s+/).filter(Boolean);
  let bucket = only;
  // `extras/vscode`: that bucket, that name.
  const slash = words.find((w) => w.includes("/"));
  if (slash) {
    const [b = "", name = ""] = slash.split("/", 2);
    const found = bucketNames.indexOf(b);
    if (found >= 0) bucket = found;
    words = words.filter((w) => w !== slash);
    if (name) words.push(name);
  }

  const scored: [number, App][] = [];
  for (const entry of prepare(apps)) {
    if (bucket >= 0 && entry.app[1] !== bucket) continue;
    let total = 0;
    for (const word of words) {
      const score =
        commandOrName(word, entry) ||
        (entry.description.includes(word) ? 40 : 0) ||
        (bucketNames[entry.app[1]] === word ? 20 : 0);
      if (!score) {
        total = -1;
        break;
      }
      total += score;
    }
    if (total < 0) continue;
    // Popularity settles close calls (about +120 at 10k stars), never a clear match.
    if (words.length) total += popularity(entry.app) * STAR_WEIGHT;
    scored.push([total, entry.app]);
  }
  // Ties: more stars, then main and the other official buckets first, as Scoop looks them up.
  scored.sort(
    (a, b) =>
      b[0] - a[0] || b[1][8] - a[1][8] || a[1][1] - b[1][1] || a[1][0].localeCompare(b[1][0]),
  );
  return scored.map(([, app]) => app);
}
