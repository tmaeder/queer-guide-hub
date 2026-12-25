# Avatar photo editor: easier face centering

Approved 2026-12-24 (option 1 of 3).

## Problem

Centering a face in the profile photo editor (`src/components/profile/AvatarChooser.tsx`) is hard:

- The photo opens centered on the image middle, not on the face.
- The crop box is 256 px tall, cramped on a phone.
- The round mask has no guide.
- There is no preview of the avatar at the size people see it.
- Controls are only a slider, rotate and reset.

## Design

Keep `react-easy-crop`. Changes:

1. **Auto-frame on open.** Run BlazeFace (already loaded on device for the photo check, `src/lib/photoCheck.ts`) on the opened photo. Take the largest face; frame a square around it so the face box is ~55% of the crop and the eyes sit slightly above center. Applied through `initialCroppedAreaPixels`. No face, a model failure or a timeout leaves the current centered start. Detection never blocks the editor.
2. **Bigger box.** Square, full width of the dialog, capped at 400 px.
3. **Guide.** A faint face oval plus a center crosshair inside the circle. Decoration only (`aria-hidden`, `pointer-events-none`).
4. **Live preview.** The cropped area rendered at 96 px and 40 px in circles beside the controls, from the same pixel crop the save uses (CSS only, no canvas).
5. **Controls.** Zoom − / + buttons around the slider, a "Center on face" button (shown only when a face was found), and arrow-key nudges via `keyboardStep`.

Rotation resets the face frame (the detected box is in unrotated coordinates).

## Not doing

- Multiple-face picker: the largest face is framed; drag covers the rest.
- Fully automatic crop without an editor: a bad detection would save silently.
