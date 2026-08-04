# Plan: no-go zones, best-of-N scoring, and a richer style library

Status: not started. Written for a fresh agent — read [AGENTS.md](../AGENTS.md) first, then
this file. Everything here builds on `src/layout/arrange.ts`, which is a pure, seeded,
dependency-free module; keep it that way.

## Why

Arrangement quality is the heart of the app and currently the weakest part of the
experience. Three complaints drive this work:

1. Real walls have obstacles (light switches, thermostats, a TV, a radiator). Today the
   engine happily places a frame on top of them.
2. Every dice roll is accepted blindly. Some rolls are noticeably worse than others, and
   the user has to keep clicking to escape a bad one.
3. Three styles (`organic`, `rows`, `eyeline`) isn't enough variety to find "the look".
   The user explicitly wants to try more compositional ideas and judge them by eye,
   including a hero-anchored salon wall.

The user also asked that added configuration stay **out of the default UI** — advanced
controls belong behind a collapsed "Advanced" disclosure, so the main toolbar keeps its
current simplicity.

## Current state (what you're building on)

`src/layout/arrange.ts` exports:

```ts
arrange(items: ArrangeItem[], wallW: number, wallH: number, opts: ArrangeOptions): ArrangeResult
// ArrangeItem  = { id, w, h }              // cm
// ArrangeOptions = { seed, minGap?, fixed?: CenterRect[], style? }
// ArrangeResult  = { placements: Record<id, {x, y}>, fits: boolean }   // x,y = CENTER in cm
```

- `organic` runs phases: seeded scatter → spread (pairwise repulsion) → compaction (pull to
  group centroid while separation holds) → recenter → hard overlap resolution → alignment
  snapping onto shared horizontal center lines → x-only re-separation → unrestricted
  fallback separation. It retries up to 8 deterministic seed variants until one `fits`.
- `rows` and `eyeline` are deterministic packers; the seed only shuffles frame order.
- `opts.fixed` already supports immovable bodies that repel movable ones (organic only) —
  this is the hook no-go zones plug into.
- The store (`src/state/store.ts`) calls `arrange` from `runArrange`; `shuffle` advances the
  seed, `setStyle` re-lays-out everything, `arrangeMissing` slots newly-ready frames around
  existing placements using `fixed`.
- Tests live in `src/layout/arrange.test.ts` with helpers `assertNoOverlaps` /
  `assertInsideWall`. Follow that style: property-based assertions over many seeds.

## Phase 1 — no-go zones

User marks rectangles on the wall photo that frames must avoid.

**Model** (`src/types.ts`): add to `WallState`

```ts
noGoZones: Rect[]   // fractions of the image, same convention as WallState.rect
```

Migrate in `store.ts: normalizeWall` (`noGoZones: w.noGoZones ?? []`) — snapshots are
version 1 and migrate by defaulting, do not bump the version.

**Geometry** (`src/utils/geometry.ts`): add a converter from image-fraction rects to
hanging-area cm space (center-based `CenterRect`), reusing `wallCmPerPx`. Zones outside or
partially outside the hanging area should be clipped to it; a zone that doesn't intersect
the area at all is dropped.

**Engine**: pass converted zones as additional `fixed` bodies. Two changes needed:

- `rows` and `eyeline` currently ignore `fixed`. Make them zone-aware: simplest correct
  approach is to reject candidate placements that intersect a zone and shift the row/line
  (or fall back to `fits: false` when no shift works). Do not silently overlap.
- Zone bodies must repel but never be pushed; the existing `fixed` flag already does this.

**UI**: zone editing belongs on the Wall step (`WallStep.tsx`), where `RectOverlayEditor`
already renders multiple rects — add an "Obstacles" mode with add/remove. `RectOverlayEditor`
supports several rects with independent colors and an `activeId`; extend it to allow
selecting among N same-kind rects (it currently assumes fixed ids like `area`/`ref`).
Render zones on the Arrange step too, as a subtle hatched or dimmed overlay, so the user
sees why frames avoid a spot.

**Tests**: frames never intersect a zone across many seeds and all styles; a zone covering
most of the area yields `fits: false` rather than an overlap.

## Phase 2 — best-of-N with an aesthetic score

Generate N candidate layouts per shuffle, score them, keep the best. This is cheap: a
single `arrange` run is sub-millisecond for realistic frame counts.

**New module** `src/layout/score.ts`, pure and unit-testable:

```ts
export interface ScoreWeights {
  balance: number // left/right + top/bottom visual weight symmetry
  gapEvenness: number // variance of nearest-neighbour gaps (lower = better)
  alignment: number // count of shared center lines / aligned edges
  compactness: number // bounding box of the composition vs the hanging area
  centering: number // composition centroid vs area center
}
export function scoreLayout(
  placed: PlacedRect[],
  wallW: number,
  wallH: number,
  weights: ScoreWeights,
): number
```

Notes on the metrics (all normalized 0..1 before weighting, higher = better):

- **balance**: treat each frame's area as weight; compare summed torque about the vertical
  center line (and horizontal). This is the "hanging mobile" intuition and matters most.
- **gapEvenness**: for each frame, distance to its nearest neighbour; score = 1 − normalized
  standard deviation. Punishes one lonely frame far from a tight cluster.
- **alignment**: fraction of frames sharing a center line or edge (within a tolerance) with
  at least one other frame.
- **compactness**: composition bounding box area ÷ hanging area, mapped so that both
  "cramped in a corner" and "sprawled to the edges" score lower than a comfortable fill.
- **centering**: 1 − normalized distance from composition centroid to area center.

**Engine API**: add an options field rather than a new exported function, so callers stay
simple:

```ts
opts.candidates?: number      // default 1 = current behaviour
opts.weights?: ScoreWeights   // default DEFAULT_WEIGHTS exported from score.ts
```

`arrange` runs `candidates` seeded variants (seeds derived deterministically from
`opts.seed`, exactly like the existing retry loop), scores each, returns the best. Keep
determinism: same seed + same candidate count ⇒ same result. Skip scoring entirely when
`candidates === 1` so the fast path is unchanged.

**Store/UI**: `candidates` and `weights` live in the store, persisted in the snapshot
(optional fields, default on load). Surface in ArrangeStep behind a collapsed **Advanced**
disclosure: a "Variations tried" slider (1–50, default ~20) and one slider per weight, with
a "Reset to defaults" button. Default toolbar stays exactly as it is today.

**Optional follow-up (only if it feels good):** instead of auto-picking, show the top 4
candidates as small thumbnails and let the user click one. Do this after the slider version
works — it needs a mini renderer.

**Tests**: with `candidates: 20` the returned layout's score is ≥ the score of the
`candidates: 1` layout for the same seed; determinism holds; scoring functions have direct
unit tests on hand-built layouts (e.g. a deliberately lopsided arrangement scores worse on
balance than its mirrored-balanced counterpart).

## Phase 3 — more styles

Add to the `ArrangeStyle` union; each is a new function in `arrange.ts` (or a `styles/`
folder if the file gets long — split at ~600 lines). All must honour `minGap`, no-go zones,
and return honest `fits`.

Priority order:

1. **`hero`** — salon wall. Largest frame anchored slightly off-center (rule-of-thirds-ish),
   remaining frames placed around it in descending size order, then relaxed with the
   organic solver holding the hero as `fixed`. This is the one the user is most excited
   about.
2. **`grid`** — true grid for same-size frames: equal row/column pitch, whole block
   centered. Falls back gracefully (or reports `fits: false`) with mixed sizes.
3. **`staircase`** — centers follow a sloped line; expose slope via advanced settings or
   derive from the hanging area's aspect. Genuinely useful for stairway walls.
4. **`column`/`masonry`** — vertical stacks of equal-width columns, for narrow walls.

Also worth trying as _forces_ inside `organic` (cheap experiments, keep if they look
better):

- **edge attraction**: weak pull that snaps frame edges into alignment with neighbouring
  edges → Mondrian-ish grids emerge naturally.
- **symmetry force**: soft pull toward the mirror position about the vertical center line.
- **gap equalization**: push gaps toward their mean, not merely above `minGap`.

Because these are subjective, expose them as separate selectable styles (or advanced
toggles) so the user can flip between them and judge by eye — that was the explicit ask.
The style picker in `ArrangeStep.tsx` will outgrow a single row of chips; move it to a
`<select>` or a wrapping chip grid with the three current styles first.

## Suggested order of work

Phase 1 → Phase 2 → Phase 3, committing each phase separately. Phase 1 is the clearest
win and unblocks nothing else; Phase 2 makes every existing and future style better; Phase
3 is open-ended experimentation that benefits from Phase 2's scoring already existing.

## Verification

Follow the verification section of AGENTS.md. Specifically for this work:

- `npm test` — every new pure function gets unit tests; keep the property-based
  no-overlap/containment assertions passing for all styles, now including zones.
- `npm run typecheck && npm run build`, and the husky pre-commit hook must pass unbypassed.
- Browser check via `.claude/launch.json` (`preview_start` with `{name: "dev"}`): mark an
  obstacle and confirm frames avoid it in every style; raise "variations tried" and confirm
  layouts visibly improve and stay put on re-render; walk each new style; confirm the
  default toolbar still looks uncluttered and the advanced panel is collapsed by default;
  reload the page and confirm zones, weights, and candidate count restore from IndexedDB.
- Note in the browser: the in-app preview's `javascript_tool` runs in an isolated world, so
  simulating file uploads requires injecting a `<script>` tag into the page's main world.

## Ideas beyond these three phases

Discussed with the user on 2026-08-04 and deliberately not folded into the phases above —
each is independent, and the first four are the highest visual payoff per line of code.

1. **Cast shadows on placed frames.** One consistent light direction, offset and blur
   scaled by frame size, in `DraggableFrame`. Does more for "does this look real" than any
   engine feature. Pure CSS.
2. **Candidate picker instead of weight sliders.** Phase 2 as specced auto-picks the best
   layout and hides five weight sliders behind "Advanced". The user wants to judge by eye,
   so promote the optional follow-up to the main interaction: "New arrangement" shows 4
   thumbnails rendered on the real wall photo and the user clicks one. Scoring still ranks
   which four to offer. Sliders become optional, or never.
3. **Optical spacing.** Replace the single `minGap` with a gap scaled by the pair's size
   (roughly `minGap × f(√area)`), so two small frames sit tighter than a small beside a
   large. A change inside `separationSweep`. This is the difference between "generated"
   and "hung by a person".
4. **Floor line → true eye level.** An optional floor line marked on the wall photo (same
   `RectOverlayEditor` machinery) lets the app center compositions at the museum standard
   ~145 cm and report heights from the floor in the measurements table.
5. **Furniture anchor ("over the sofa").** Mark the sofa/console rect; the composition
   targets ~⅔–¾ of its width and sits 15–25 cm above it. Phase 1's rect UI reused as an
   attractor rather than a repeller, so it is nearly free once zones exist — and it is the
   most common real-world case.
6. **Visual weight from the images.** Sample mean luminance of each composite (already
   generated in `composeFrame`) and weight the balance metric by `area × darkness`. Dark,
   busy pictures read heavier and want to sit lower and more central.
7. **Symmetry style.** Mirrored pairs about the vertical center line — the classic
   decorator look, distinct from the symmetry _force_ mentioned in phase 3.
8. **Layout history.** ←/→ through the last N arrangements with the option to pin
   favourites; today a shuffle destroys the good layout you just had.
9. **Annotations on the wall photo**: nail/hook markers and dimension lines, toggleable.
   That data currently only exists in the measurements table.

## Out of scope here (see ROADMAP.md)

AI-assisted frame extraction, perspective correction, alpha-mask frame silhouettes, PNG
export, and drag-time alignment snapping. Live physics-while-dragging (neighbours pushed
aside in real time as you drag) is a natural sibling of this work but is deliberately left
for later — land these three phases first.
