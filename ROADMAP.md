# Roadmap

Deferred features, in rough priority order. Design constraints that already exist in the
code are noted so implementations slot in cleanly.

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

- Multiple saved projects / named walls.
- Live physics while dragging: neighbours pushed aside in real time (the solver is fast
  enough to run per pointer move).
- Frame quantity field (duplicate currently covers this).
