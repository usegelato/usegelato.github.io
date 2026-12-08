set shell := ["pwsh", "-NoProfile", "-Command"]
set windows-shell := ["powershell.exe", "-NoProfile", "-Command"]

# List available recipes
default:
    @just --list

# Install dependencies using the frozen lockfile
install:
    bun install --frozen-lockfile

# Start the dev server on http://localhost:4321
dev:
    bun run dev

# Lint, format check and type check
check:
    bun run check

# Auto-fix formatting and lint issues
fmt:
    bun run check:fix

# Build the static site into dist
build:
    bun run build

# Serve the built site
preview:
    bun run preview

# Audit dependencies for known vulnerabilities
audit:
    bun audit
