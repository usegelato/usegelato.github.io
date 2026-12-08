# gelato-web

The website for [Gelato](https://github.com/usegelato/gelato), a Scoop-compatible package
manager for Windows. Built with [Astro](https://astro.build), [Tailwind CSS](https://tailwindcss.com)
and [Bun](https://bun.sh); the output is a static site in `dist`.

Live at <https://usegelato.github.io>: every push to `main` builds and publishes it to GitHub
Pages (`.github/workflows/deploy.yml`).

## Develop

```powershell
bun install --frozen-lockfile
bun run dev        # http://localhost:4321
bun run check      # Biome lint + format check, astro check
bun run build      # static site in dist
bun run preview    # serve dist
```

`just` wraps the same commands (`just dev`, `just check`, …).

## Pages

| Path               | Source                            |
| ------------------ | --------------------------------- |
| `/`                | `src/pages/index.astro`           |
| `/install`         | `src/pages/install.astro`         |
| `/getting-started` | `src/pages/getting-started.astro` |
| `/changelog`       | `src/pages/changelog.astro`       |

Shared links and the install command live in `src/site.ts`.

## The app search (parked)

Not published yet: its page and index are `src/pages/_search.astro` and
`src/pages/_search-index.json.ts`, which Astro skips because of the `_`. To bring it back,
drop the `_` from both and restore the nav link in `src/layouts/Base.astro`.

`/search` searches every app in Scoop's known buckets, in the browser. The build makes its
index, `/search-index.json` (`src/apps.ts`): it downloads each bucket's tarball from GitHub
and reads the manifests, so the index is as fresh as the last build. The matching and ranking
are in `src/fuzzy.ts`.

With `GITHUB_TOKEN` set, the build also asks GitHub's API for each app's repository stars
(about 40 requests), which help rank close matches. The token is only used during the build
and isn't in the site. Without it the build still works, ranking by relevance alone:

```powershell
$env:GITHUB_TOKEN = gh auth token; bun run build
```

Logos load in the visitor's browser, lazily: the site's icon from DuckDuckGo's icon service,
or the GitHub owner's avatar.

## Adding a release to the changelog

Add `src/content/changelog/<version>.md`:

```markdown
---
version: 0.6.0
date: 2026-12-20
summary: One line for the home page.
---

### New

- **Bold lead-in.** What changed, for people who use Gelato.
```

Use `### New`, `### Better`, `### Fixed` and `### Security` as needed. The newest version also
becomes the version shown in the footer and on the home page.

## Updating the benchmarks

The Performance section on the home page shows `src/data/benchmarks.json`, measured by the
[Benchmark workflow](https://github.com/usegelato/gelato/actions/workflows/bench.yml) in the gelato
repo (`scripts/bench.ps1`) on a GitHub-hosted Windows runner. Don't benchmark locally. To refresh it,
run the workflow, then copy its `bench.json` over the file:

```powershell
gh run download <run-id> --repo usegelato/gelato -n bench-results -D bench
Copy-Item bench/bench.json src/data/benchmarks.json
```

Without the file the section isn't shown.

## Design

Dark first, with a light theme toggle in the footer. Every section is a full-width `Band`
(`src/components/Band.astro`): the content column is framed by vertical rules that line up from
band to band, with hatched gutters on title bands. Colours are CSS variables in
`src/styles/global.css`. The top band (nav) is sticky; anchored sections use `scroll-mt-16` so
they land below it.

## Emoji

The emoji are Apple's, self-hosted as 64px PNGs in `public/emoji` (from
`emoji-datasource-apple@16.0.0`) and drawn with `src/components/Emoji.astro`. To add one, download
`https://cdn.jsdelivr.net/npm/emoji-datasource-apple@16.0.0/img/apple/64/<codepoint>.png` into
`public/emoji` and add it to the map in the component.

The emoji images are © Apple Inc. and are **not** covered by this project's license.
