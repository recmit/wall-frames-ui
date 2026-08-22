# Roadmap

Deferred features, in rough priority order. Design constraints that already exist in the
code are noted so implementations slot in cleanly.

## Photo library — upload photos and frames independently, match them later

Today a photo can only be uploaded from inside a frame (`FrameSpec.photoBlobId`), so you
must decide the pairing at upload time. The workflow people actually want: dump in the
photos you care about, add frames separately, then try pairings and swap them around.

- New top-level entity (`Photo { id, name, blobId, size }`) in `types.ts`, held in the
  store next to `frames` and added to `Snapshot` (defaulted in the `normalize*` helpers —
  never bump the version) and to the `.wallframes` file's blob table.
- `FrameSpec.photoBlobId` becomes `photoId` referencing the library. Keep a normalize step
  that migrates an old inline `photoBlobId` into a library entry so saved projects load.
- Blob GC in `store.ts` must count library references, or unassigned photos get collected.
- UI: a photos panel/step with a grid, plus assignment from both directions (pick a photo
  for a frame; pick a frame for a photo). Re-assigning triggers `recompositeFrame`.
- Follow-ups this unlocks: warn when a photo's aspect fights its opening (heavy crop),
  "shuffle photos" across frames, and an unassigned-photos badge.
- **Nothing is lost by the upgrade**: the library is additive, and the normalize step
  migrates existing projects (inline photo → library entry, still assigned to its frame).

## Projects and walls (a level above the current single wall)

Needs no backend — it is more state in the same store and the same IndexedDB, and
`arrange()` is already pure and fast. What it does raise is storage durability: several
walls with a shared library runs to tens of megabytes, and the app has never called
`navigator.storage.persist()`, so a browser may evict the lot under pressure (Safari
drops non-installed sites after about a week idle — the reason the onboarding note pushes
"install as an app"). Request persistence before people keep several walls in there. If
durability still bites, the next step is the File System Access API — a project folder on
disk the app reads and writes — not a server, and emphatically not Electron, which would
cost per-OS builds, signing and updates to buy back what the app already has for free:
open a URL, nothing to install, works on a phone in front of the wall.

Today the store holds exactly one `wall` and one flat `frames` list, so there is no way to
plan two walls at once — a second wall means overwriting the first (or exporting a
`.wallframes` file first and re-importing later). The intended shape, once the photo
library above exists:

- `Project { id, name, walls: Wall[], frames: FrameSpec[], photos: Photo[] }` — the frame
  and photo libraries live at PROJECT level so a frame bought once can be tried on several
  walls, and one photo can be considered for several frames.
- `Wall` owns the photo, the hanging rect, the scale, and its own `placements` map, plus
  the set of frame ids actually hung on it. So a frame's presence on a wall is a selection,
  not a copy — "hidden"/"not on this wall" is just absence from that set, and the frame
  stays in the library for another wall.
- `placements` moves from one store-level record to per-wall, keyed by frame id; `arrange()`
  itself needs no change since it is already a pure function of frames + area.
- A frame hung on two walls at once is the one genuinely ambiguous case (one physical
  frame, two plans). Simplest honest answer: allow it, and surface a "used on 2 walls" hint
  rather than silently duplicating.
- Migration: the existing single wall becomes a one-wall project named after its date; the
  same `normalize*` path handles it, so saved projects keep opening.

## AI wall cleanup / retouch

Wall photos have picture hooks, nail holes, scuffs, and existing frames in them, which
make the preview hard to read. An AI inpainting pass ("clean the wall") would produce a
retouched copy of the wall image used purely for display.

- Keep the original blob and store the retouched one alongside it with a toggle — the
  scale math must keep running against a known-good image, and the user should be able to
  see that nothing real was invented under a frame.
- Same provider-agnostic, user-supplied-key model as AI frame extraction; belongs behind
  the same settings UI.
- Related: detecting existing hooks/obstacles feeds the no-go zones in
  [plans/aesthetic-layout-engine.md](plans/aesthetic-layout-engine.md).
- **Try an on-device model first** (WebGPU / ONNX Runtime Web: segmentation plus a small
  inpainting model). It is the only option that keeps both promises the app currently
  makes — photos never leave the machine, and the whole thing is a static site. The cost
  is model weights, so load them lazily behind the feature and feature-detect WebGPU
  rather than bloating the initial bundle. Spike this before assuming a hosted API.
- **If hosted: the user's key, straight from the browser to the provider.** Viable where
  the provider allows browser origins (Anthropic does, via the explicit
  `anthropic-dangerous-direct-browser-access` opt-in header); some services refuse
  browser calls entirely, which simply rules them out as options here.
- **No proxy of our own — decided, not open.** A proxy would see every user's wall photo
  by construction, and any key routed through it. That trades away the privacy claim in
  the README for convenience. The only thing a proxy buys is keyless "just click it" for
  people without an API key, and that also drags in cost control, rate limiting and abuse
  handling. Not worth it for this app.
- Whichever route: the privacy line in the README stops being unconditionally true the
  moment an image is sent anywhere. Any hosted path needs explicit per-action consent, not
  a settings checkbox someone ticked once.

## AI-assisted frame extraction

The v1 heuristic (`extraction/detect.ts`) handles straight-on product photos on clean
backgrounds. An AI detector would handle lifestyle shots, busy backgrounds, and angled
photos.

- Implement additional `FrameDetector`s behind the existing interface in
  `extraction/detect.ts` — the UI already funnels detection through it (`detectFromBlob`,
  "Re-detect" button).
- **Provider-agnostic**: support multiple vision APIs (Anthropic, OpenAI, background-removal
  services), selected in a settings UI. This is a client-only app, so the user supplies
  their own API key, stored locally (never in the persisted project snapshot).
- Detector should return `crop` and `opening` fractions; fall back to the heuristic when
  the API is unavailable or the user has no key.
- Freeform (non-preset) opening masks for unusual mats belong here too: an AI detector
  can return a mask/path where the preset shapes (`rect`/`rounded`/`oval`/`arch`, already
  shipped) don't fit.
- **The wall side has only a colour heuristic** (`extraction/detectWallArea.ts`, behind
  "Suggest area"): largest uniform-colour rectangle, which gives up on patterned walls,
  strong shadows, and walls already covered in furniture. A vision detector would propose
  the usable area properly, and could also find the reference object itself once it
  recognizes a sheet of paper or a credit card. Same interface shape: return fractions,
  fall back to the heuristic, then to `DEFAULT_WALL_RECT`.

## Non-rectangular frame silhouettes (alpha mask)

Ornate/round frames don't fill their bounding box. Visual half: run the white-background
heuristic at full resolution to build an alpha mask so composites get transparent
backgrounds (also improves rectangular frames photographed with soft shadows). Physics
half: intentionally NOT planned — bounding boxes are how frames read on a real wall, and
collision/measurements stay bounding-box based.

## Perspective (corner-pin) correction

For angled product/wall photos. User pins the 4 corners of the frame; the image is warped
to a straight-on view before `crop`/`opening` are applied. Ideally folded into the AI
detector (return 4 corners instead of a box). Needs a WebGL or per-scanline canvas warp —
the compositing pipeline (`compositing/composeFrame.ts`) is the integration point.

In practice the **wall photo** is the bigger pain: nobody shoots a wall perfectly
square-on, so the hanging area is always a slight trapezoid forced into an axis-aligned
rect, and the error propagates into every measurement (the straight-on assumption is
documented in `AGENTS.md` and `WallState`). Wall-side plan: pin the 4 corners of the
hanging area (or of a rectangular reference sheet taped to the wall), derive the homography,
and rectify the wall image once at upload; everything downstream keeps working in fractions
of the rectified image, so only the upload path and an un-warp for display change. Worth
doing before the product-photo half, and it can be corner-pinned manually — no AI needed,
though an AI detector could propose the corners.

## Export arrangement as image

Render the wall photo + placed composites + optional measurement annotations to a canvas
and download as PNG. All inputs (blobs, placements, scale math) already exist in the store.

## Alignment snapping

While dragging in `arrange/DraggableFrame.tsx`, snap to edges/centers of other frames with
guide lines. Keep the snap logic pure (like `layout/arrange.ts`) so it's testable.

## Layout aesthetics — planned in detail

No-go zones (obstacles frames must avoid), best-of-N candidate generation with a tunable
aesthetic score, and a wider style library (hero/salon, grid, staircase, masonry) plus new
force flavors. Fully specced in [plans/aesthetic-layout-engine.md](plans/aesthetic-layout-engine.md)
— start there rather than improvising on `layout/arrange.ts`.

## Smaller ideas

- Live physics while dragging: neighbours pushed aside in real time (the solver is fast
  enough to run per pointer move).
- Frame quantity field (duplicate currently covers this).
- Make the rect selector chips ("Hanging area / Reference object", "Frame edge / Photo
  opening") read as a selector rather than a filter. Nested rects are clickable again, but
  a user who doesn't notice the chips has no other cue that two rects are editable — a
  label like "Editing:" (added on the wall step) or clicking a rect's own label chip.
