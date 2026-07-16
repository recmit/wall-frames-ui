# Wall Frames

Plan a gallery wall before you pick up a hammer.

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

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (layout engine, geometry, detection)
npm run build      # typecheck + production build
```

Stack: Vite, React 19, TypeScript (strict), Zustand, idb-keyval. No backend.

Agents/contributors: start with [AGENTS.md](AGENTS.md). Planned work: [ROADMAP.md](ROADMAP.md).
