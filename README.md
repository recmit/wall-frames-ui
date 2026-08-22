# Wall Frames

Plan a gallery wall before you pick up a hammer.

**→ [Open the app](https://recmit.github.io/wall-frames-ui/)** — nothing to install, no
account, and your photos never leave your browser.

Want to look around first? On the upload screen, **Load an example wall** fills the app
with a furnished room and six frames you can rearrange straight away.

1. **Wall** — upload a straight-on photo of your wall, drag a rectangle over the hanging
   area, and enter its real width. That single measurement calibrates everything.
2. **Frames** — for each frame you own (or plan to buy), upload its product photo (the
   front-facing shot from the listing works great), enter its outer dimensions, and upload
   the photo you'll put inside. The app auto-detects the frame's edge in the product image,
   crops away the background, and composites your photo into the opening.
3. **Arrange** — your frames appear on the wall photo at true scale. A seeded force layout
   suggests a well-distributed arrangement; hit **New arrangement** for another take, or
   drag frames to fine-tune. A measurements table gives you tape-measure distances for
   actually hanging everything.

Everything runs in your browser — photos never leave your machine, and your project
persists locally (IndexedDB) across reloads.

## Using it

Open the app, and that's it — there is nothing to install and no account to make.

**Install it as an app (recommended).** In Safari, `File → Add to Dock`; in Chrome, the
install icon in the address bar. Besides getting its own window and working offline, this
is what keeps your project safe: Safari erases the storage of ordinary websites you
haven't visited in 7 days, and installed apps are exempt.

**Save to file.** The header's **Save to file** button writes the whole project — wall
photo, frames, arrangement — to one `.wallframes` file. **Open file** loads it back, on
this computer or any other. Use it as a backup, or to send a plan to someone else.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (layout engine, geometry, detection)
npm run build      # typecheck + production build
```

Stack: Vite, React 19, TypeScript (strict), Zustand, idb-keyval. No backend.

Pushing to `main` builds and publishes to GitHub Pages
(`.github/workflows/deploy.yml`). A project site is served from a subpath, so the workflow
builds with `BASE_PATH=/<repo>/`; any host that serves from the root needs no `BASE_PATH`
at all.

Agents/contributors: start with [AGENTS.md](AGENTS.md). Planned work: [ROADMAP.md](ROADMAP.md).
