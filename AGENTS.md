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
├── utils/units.ts            # cm ↔ inch conversion/formatting
├── utils/geometry.ts         # rect math (clamp, overlap, inset, wall scale)
├── layout/arrange.ts         # seeded force layout (repulsion + containment + centering)
├── extraction/detect.ts      # FrameDetector interface + white-bg heuristic (AI: see ROADMAP)
├── compositing/composeFrame.ts # canvas: crop region + photo cover-fit into opening → Blob
└── components/
    ├── common/               # ImageDrop (upload), RectOverlayEditor (drag/resize rects)
    ├── wall/WallStep.tsx     # step 1: wall photo, hanging-area rect, real width
    ├── frames/               # step 2: FramesStep list + FrameEditor modal
    └── arrange/              # step 3: ArrangeStep, DraggableFrame, MeasurementsPanel
```

## Core invariants

- **All real-world lengths are stored in cm.** Inches exist only at the display/input
  boundary (`utils/units.ts`). Never store inches.
- **Rects over images are stored as fractions (0..1) of the image**, so they survive any
  display size. `FrameSpec.crop` and `.opening` are fractions of the ORIGINAL product image.
- **`FrameSpec.crop` defines the frame's real-world extent**: `outerCm` maps to the crop
  region, not the raw uploaded image (product photos have background padding).
- **`Placement` is the frame's CENTER in cm** relative to the top-left of the wall rect.
- **`arrange()` is pure and seeded** — same inputs ⇒ same layout. "New arrangement" just
  advances the seed. Failed layouts return `fits: false` (UI shows a warning banner); when
  `fits` is true, no-overlap and containment are guaranteed. Keep it dependency-free.
- **Blobs live in IndexedDB, referenced by id.** `state/persist.ts` owns storage;
  `store.ts` keeps an in-memory blobId → object-URL map and garbage-collects unreferenced
  blobs. Never put blobs or object URLs in the persisted snapshot.
- The wall photo is assumed to be shot straight-on (no perspective correction yet).

## Verification

Logic changes: `npm test` (layout no-overlap/determinism properties, geometry, units,
detector). Then `npm run typecheck`.

UI changes: launch the dev server (`.claude/launch.json` has a `dev` config for browser
preview) and walk the smoke flow:

1. Upload a wall photo → drag the hanging-area rect → enter a width (e.g. 200 cm); the
   derived height should match the rect's aspect ratio.
2. Add a frame: upload a product image with background padding → the crop should hug the
   frame automatically; upload an inner photo → the preview shows it inside the opening.
3. Add a second frame with different dimensions → Arrange tab: sizes must be proportional
   (a 50 cm frame ≈ ¼ of a 200 cm area), frames well-distributed, none overlapping.
4. Shuffle several times, drag a frame (it must clamp to the area), and check the
   measurements table updates and matches the visual position.
5. Reload the page — everything must restore from IndexedDB.

Test images can be generated with a small node script (solid-color PNGs with white padding
exercise the auto-crop heuristic).

## Roadmap

See [ROADMAP.md](ROADMAP.md) before adding features — AI-assisted frame extraction
(provider-agnostic) and perspective correction are designed but intentionally deferred.
