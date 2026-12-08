import { type CollectionEntry, getCollection } from "astro:content";

export type Release = CollectionEntry<"changelog">;

function parts(version: string): number[] {
  return version.split(".").map(Number);
}

function compare(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** All releases, newest first. */
export async function getReleases(): Promise<Release[]> {
  const all = await getCollection("changelog");
  return all.sort((a, b) => compare(b.data.version, a.data.version));
}

export async function getLatest(): Promise<Release> {
  const [latest] = await getReleases();
  if (!latest) throw new Error("src/content/changelog has no releases");
  return latest;
}

/** Anchor id for a release on the changelog page, e.g. "v0.5.0". */
export function anchor(version: string): string {
  return `v${version}`;
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
