/**
 * The app index behind /search: every manifest in Scoop's known buckets, read at build time
 * from each bucket's GitHub tarball (one request per bucket, no API rate limit).
 */
/** Scoop's known buckets, in its lookup order (as gelato's `bucket.rs` lists them). */
export const buckets = [
  ["main", "ScoopInstaller/Main"],
  ["extras", "ScoopInstaller/Extras"],
  ["versions", "ScoopInstaller/Versions"],
  ["nirsoft", "ScoopInstaller/Nirsoft"],
  ["sysinternals", "ScoopInstaller/Sysinternals"],
  ["php", "ScoopInstaller/PHP"],
  ["nerd-fonts", "matthewjberger/scoop-nerd-fonts"],
  ["nonportable", "ScoopInstaller/Nonportable"],
  ["java", "ScoopInstaller/Java"],
  ["games", "ScoopInstaller/Games"],
] as const;

/**
 * One app: name, index into `buckets`, version, description, homepage, license, the commands
 * it adds (space-separated), its GitHub repository (`owner/repo`, or empty) and that
 * repository's stars (0 when unknown).
 */
export type App = [string, number, string, string, string, string, string, string, number];

export interface Index {
  generated: string;
  buckets: { name: string; repo: string }[];
  apps: App[];
}

const MAX_DESCRIPTION = 240;

let cached: Promise<Index> | undefined;

/** Builds the index once per build (or dev server). */
export function getIndex(): Promise<Index> {
  cached ??= build();
  return cached;
}

async function build(): Promise<Index> {
  const lists = await Promise.all(buckets.map(([, repo], i) => bucketApps(repo, i)));
  const apps = lists.flat().sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  const stars = await starsOf(new Set(apps.map((app) => app[7]).filter(Boolean)));
  for (const app of apps) app[8] = stars.get(app[7].toLowerCase()) ?? 0;
  return {
    generated: new Date().toISOString(),
    buckets: buckets.map(([name, repo]) => ({ name, repo })),
    apps,
  };
}

async function bucketApps(repo: string, bucket: number): Promise<App[]> {
  const url = `https://codeload.github.com/${repo}/tar.gz/HEAD`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`can't download ${url}: ${response.status}`);
  if (!response.body) throw new Error(`${url} sent nothing`);
  const tar = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const files = untar(new Uint8Array(tar));
  // Scoop reads `bucket/` if the repository has one, else the top folder.
  const inBucket = [...files].filter(([path]) => /^[^/]+\/bucket\/[^/]+\.json$/i.test(path));
  const manifests = inBucket.length
    ? inBucket
    : [...files].filter(([path]) => /^[^/]+\/[^/]+\.json$/i.test(path));
  const decoder = new TextDecoder();
  const apps: App[] = [];
  for (const [path, bytes] of manifests) {
    const name = path.slice(path.lastIndexOf("/") + 1, -".json".length);
    try {
      const manifest = JSON.parse(decoder.decode(bytes).replace(/^﻿/, ""));
      apps.push([
        name,
        bucket,
        text(manifest.version),
        text(manifest.description).slice(0, MAX_DESCRIPTION),
        text(manifest.homepage),
        license(manifest.license),
        commands(name, manifest),
        repository(manifest, repo),
        0,
      ]);
    } catch {
      // A manifest that isn't valid JSON isn't installable either.
    }
  }
  if (!apps.length) throw new Error(`no manifests found in ${repo}`);
  return apps;
}

const GITHUB_REPO =
  /^https?:\/\/(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/i;
/** Paths on github.com that aren't owners. */
const NOT_OWNERS = new Set(["sponsors", "orgs", "apps", "features", "marketplace", "topics"]);

/**
 * The app's GitHub repository: its homepage's, else the one its downloads come from (7-Zip
 * downloads from `ip7z/7zip`). Never the bucket itself.
 */
function repository(manifest: Record<string, unknown>, bucketRepo: string): string {
  const urls: unknown[] = [manifest.homepage, manifest.url];
  const architecture = manifest.architecture;
  if (architecture && typeof architecture === "object") {
    for (const arch of Object.values(architecture)) {
      if (arch && typeof arch === "object" && "url" in arch) urls.push(arch.url);
    }
  }
  const checkver = manifest.checkver;
  if (checkver && typeof checkver === "object" && "github" in checkver) urls.push(checkver.github);
  for (const url of urls.flat()) {
    if (typeof url !== "string") continue;
    const match = GITHUB_REPO.exec(url);
    if (!match) continue;
    const [, owner = "", name = ""] = match;
    const repo = `${owner}/${name}`;
    if (NOT_OWNERS.has(owner.toLowerCase()) || repo.toLowerCase() === bucketRepo.toLowerCase()) {
      continue;
    }
    return repo;
  }
  return "";
}

/**
 * Stars of each repository, by lowercase `owner/repo`, from GitHub's GraphQL API: 100
 * repositories a request. Needs `GITHUB_TOKEN`; without it, or should GitHub refuse, apps
 * simply rank without stars.
 */
async function starsOf(repos: Set<string>): Promise<Map<string, number>> {
  const stars = new Map<string, number>();
  const token: string | undefined = import.meta.env.GITHUB_TOKEN;
  if (!token) {
    console.warn("search index: no GITHUB_TOKEN, so apps rank without GitHub stars");
    return stars;
  }
  const list = [...repos];
  const batches: string[][] = [];
  for (let i = 0; i < list.length; i += 100) batches.push(list.slice(i, i + 100));
  const quote = JSON.stringify;
  const fetchBatch = async (batch: string[]) => {
    const fields = batch.map((repo, i) => {
      const [owner, name] = repo.split("/");
      return `r${i}: repository(owner: ${quote(owner)}, name: ${quote(name)}) { stargazerCount }`;
    });
    for (let attempt = 0; ; attempt++) {
      const response = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: `{ ${fields.join("\n")} }` }),
      });
      // GitHub's secondary rate limit answers bursts with 403 or 429 and says when to retry.
      if ((response.status === 403 || response.status === 429) && attempt < 2) {
        const wait = Number(response.headers.get("retry-after")) || 10;
        await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 60) * 1000));
        continue;
      }
      if (!response.ok) throw new Error(`GitHub said ${response.status}`);
      const { data } = (await response.json()) as {
        data?: Record<string, { stargazerCount: number } | null>;
      };
      batch.forEach((repo, i) => {
        const found = data?.[`r${i}`];
        if (found) stars.set(repo.toLowerCase(), found.stargazerCount);
      });
      return;
    }
  };
  // A few at a time: GitHub frowns on bursts.
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++] ?? [];
      try {
        await fetchBatch(batch);
      } catch (error) {
        console.warn(`search index: no stars for ${batch.length} repositories: ${error}`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return stars;
}

function text(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value))
    return value
      .filter((v) => typeof v === "string")
      .join(" ")
      .trim();
  return "";
}

/**
 * The commands an app adds (its `bin` entries: `rg` for ripgrep), space-separated, leaving
 * out the app's own name. `bin` is a path, or `[path, alias, ...]`, or a list of either, at
 * the top or under `architecture.*`.
 */
function commands(app: string, manifest: Record<string, unknown>): string {
  const sources = [manifest.bin];
  const architecture = manifest.architecture;
  if (architecture && typeof architecture === "object") {
    for (const arch of Object.values(architecture)) {
      if (arch && typeof arch === "object" && "bin" in arch) sources.push(arch.bin);
    }
  }
  const names = new Set<string>();
  const add = (entry: unknown) => {
    if (typeof entry === "string") {
      names.add(entry.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, ""));
    } else if (Array.isArray(entry)) {
      const [path, alias] = entry;
      if (typeof alias === "string" && alias) names.add(alias);
      else add(path);
    }
  };
  for (const bin of sources) {
    if (Array.isArray(bin)) bin.forEach(add);
    else add(bin);
  }
  names.delete(app);
  return [...names]
    .map((n) => n.toLowerCase())
    .filter((n) => n && n !== app.toLowerCase())
    .slice(0, 8)
    .join(" ");
}

function license(value: unknown): string {
  if (value && typeof value === "object" && "identifier" in value) return text(value.identifier);
  return text(value);
}

/** The regular files of a tar archive, by path. Handles ustar prefixes and pax paths. */
function untar(tar: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  const field = (at: number, length: number) =>
    decoder.decode(tar.subarray(at, at + length)).replace(/\0.*$/s, "");
  let paxPath: string | undefined;
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const name = field(offset, 100);
    if (!name) break;
    const size = Number.parseInt(field(offset + 124, 12).trim() || "0", 8);
    const type = String.fromCharCode(tar[offset + 156] ?? 0);
    const prefix = field(offset + 345, 155);
    const data = tar.subarray(offset + 512, offset + 512 + size);
    if (type === "x") {
      paxPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(decoder.decode(data))?.[1];
    } else {
      if (type === "0" || type === "\0") {
        files.set(paxPath ?? (prefix ? `${prefix}/${name}` : name), data);
      }
      paxPath = undefined;
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
