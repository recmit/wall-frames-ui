# Wall Frames — agent guide

A client-only web app for planning a gallery wall: upload a wall photo, mark the hanging
area and its real width, add frames (product photo + real dimensions + the photo that goes
inside), then auto-arrange them at true scale and fine-tune by dragging. No backend — all
data lives in the browser (IndexedDB).

## Commands

| Command             | What it does                                |
| ------------------- | ------------------------------------------- |
| `npm run dev`       | Vite dev server on http://localhost:5173    |
| `npm test`          | Vitest unit tests (pure logic only, no DOM) |
| `npm run typecheck` | `tsc -b` (strict mode)                      |
| `npm run lint`      | oxlint                                      |
| `npm run format`    | Prettier over the repo                      |
| `npm run build`     | typecheck + production build                |

Pre-commit hook (husky): lint-staged (prettier + oxlint on staged files), typecheck, tests.
Keep all three green — don't bypass with `--no-verify`.

## Architecture

Three-step flow, all state in one Zustand store, persisted to IndexedDB.

```
src/
├── types.ts                  # Core model: WallState, FrameSpec, Placement, Unit
├── state/store.ts            # Zustand store + all actions (the only mutable state)
├── state/persist.ts          # IndexedDB: blob store + debounced JSON snapshot
├── state/projectFile.ts      # .wallframes export/import (snapshot + base64 images)
├── utils/units.ts            # cm ↔ inch conversion/formatting
├── utils/geometry.ts         # rect math (clamp, overlap, inset, wall scale)
├── layout/arrange.ts         # seeded layouts: organic (force+compaction+alignment), rows, eyeline
├── extraction/detect.ts      # FrameDetector interface + white-bg heuristic (AI: see ROADMAP)
├── compositing/composeFrame.ts # canvas: crop region + photo cover-fit into shaped opening → Blob
└── components/
    ├── common/               # ImageDrop (upload), RectOverlayEditor (drag/resize rects)
    ├── wall/WallStep.tsx     # step 1: wall photo, hanging-area rect, real width
    ├── frames/               # step 2: FramesStep list + FrameEditor modal
    └── arrange/              # step 3: ArrangeStep, DraggableFrame, MeasurementsPanel
```

## Core invariants

- **All real-world lengths are stored in cm.** Inches exist only at the display/input
  boundary (`utils/units.ts`). Never store inches.
- **Wall scale has two modes** (`WallState.scaleMode`): `measured` (user-entered
  `realWidthCm` of the hanging area) or `reference` (an object of known size marked in the
  photo — presets in `utils/referenceObjects.ts`, math + honest accuracy estimate in
  `utils/geometry.ts: wallCmPerPx / referenceAccuracy`). All consumers go through
  `wallRealSizeCm`; never read `realWidthCm` directly. The reference object must lie flat
  in the wall plane — the UI says so; don't remove that hint.
- **Rects over images are stored as fractions (0..1) of the image**, so they survive any
  display size. `FrameSpec.crop` and `.opening` are fractions of the ORIGINAL product image.
- **`FrameSpec.crop` defines the frame's real-world extent**: `outerCm` maps to the crop
  region, not the raw uploaded image (product photos have background padding).
- **The crop's pixel aspect always equals `outerCm.w / outerCm.h`** (the typed dimensions
  are ground truth; the crop reshapes to follow via `reshapeRectToAspect`, and the rect
  editor resizes it ratio-locked), so composites are never distorted on the wall. The raw
  detected aspect is kept in `detectedAspectPx` purely to warn on >10% disagreement.
- **`Placement` is the frame's CENTER in cm** relative to the top-left of the wall rect.
- **`arrange()` is pure and seeded** — same inputs ⇒ same layout. "New arrangement" just
  advances the seed. Three styles: `organic` (force layout with compaction + center-line
  alignment), `rows`, `eyeline`; `fixed` frames are honored only by organic (used when
  slotting in newly added frames). Failed layouts return `fits: false` (UI shows a warning
  banner); when `fits` is true, no-overlap and containment are guaranteed. Keep it
  dependency-free.
- **Opening shapes** (`rect`/`rounded`/`oval`/`arch`) only affect the canvas clip path in
  `composeFrame` — the opening stays a bounding-box Rect in the model.
- **Blobs live in IndexedDB, referenced by id.** `state/persist.ts` owns storage;
  `store.ts` keeps an in-memory blobId → object-URL map and garbage-collects unreferenced
  blobs. Never put blobs or object URLs in the persisted snapshot.
- **One snapshot shape, two homes.** The same `Snapshot` is written to IndexedDB and
  embedded in a `.wallframes` project file (with its blobs base64'd alongside). Both go
  through `store.adoptSnapshot`, so a field added to `Snapshot` must default in the
  `normalize*` helpers — never bump the version. Project files are user-supplied input:
  `parseProjectFile` validates them and throws user-facing messages.
- **The app is a deployable static site.** It ships a manifest + service worker
  (`public/`), and `vite.config.ts` takes `base` from `BASE_PATH` for hosts that serve from
  a subpath. Absolute URLs to public assets must go through `import.meta.env.BASE_URL`.
- The wall photo is assumed to be shot straight-on (no perspective correction yet).

## Verification

Logic changes: `npm test` (layout no-overlap/determinism properties, geometry, units,
detector). Then `npm run typecheck`.

UI changes: launch the dev server (`.claude/launch.json` has a `dev` config for browser
preview) and walk the smoke flow:

1. Upload a wall photo → drag the hanging-area rect → enter a width (e.g. 200 cm); the
   derived height should match the rect's aspect ratio. Switch to "Reference object"
   mode: the derived area size must equal (area px / object px) × object width for the
   chosen preset, the marking rect must resize ratio-locked, and shrinking it must
   eventually flip the accuracy line into a too-small warning. Switching back to
   "I measured it" must restore the entered width.
2. Add a frame: upload a product image with background padding → the crop should hug the
   frame automatically (reshaped to the typed W:H ratio); upload an inner photo → the
   preview shows it inside the opening. Enter dimensions whose ratio is >10% off the
   photo → a mismatch warning must appear; correct them → it clears and the crop snaps.
3. Switch the opening shape to Oval → the preview clips the photo to an ellipse.
4. Add a second frame with different dimensions → Arrange tab: sizes must be proportional
   (a 50 cm frame ≈ ¼ of a 200 cm area), frames well-distributed, none overlapping.
5. Try all three styles: Organic (compact cluster, frames snapped to shared center
   lines), Rows (aligned rows), Eye-line (single center line; warns when it can't fit).
   Shuffle several times per style, drag a frame (it must clamp to the area), and check
   the measurements table updates and matches the visual position.
6. Reload the page — everything must restore from IndexedDB.
7. "Save to file" → "Reset" → "Open file" on the downloaded `.wallframes` must restore the
   same wall, frames and placements. Feeding a non-project file to "Open file" must show a
   friendly message and leave the current project untouched.

Test images can be generated with a small node script (solid-color PNGs with white padding
exercise the auto-crop heuristic).

## Roadmap

See [ROADMAP.md](ROADMAP.md) before adding features — AI-assisted frame extraction
(provider-agnostic) and perspective correction are designed but intentionally deferred.
