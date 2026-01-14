# PDF Pipeline

The PDF flow lives in `frontend/src/app/app.ts`.

Main stages:
1. Load source PDF
   - `loadPdf()` uses `pdfjs-dist` to load and render pages on canvas.
   - `collectObjects()` scans widget annotations and stores bounding boxes for fields.

2. Layout capture
   - User draws header/footer/sections on the canvas.
   - Sections are stored as `sandboxSections` with a `mode`:
     - `section`: regular content block
     - `repeat`: repeat block using array path
     - `hide`: white-out area
     - `spacer`: empty space block

3. Mapping
   - User maps PDF fields to form fields.
   - Mappings are stored in `mappings` keyed by PDF field id.

4. Render output PDF
   - `renderNewPdf()` creates a fresh PDF with `pdf-lib`.
   - It embeds selected regions from the source pages, applies hide blocks, stacks body sections, and renders mapped values.
   - Output is stored as a browser blob URL and shown in the preview iframe.

5. Export filled PDF
   - `exportFilledPdf()` writes the mapped values directly into a copy of the source PDF and triggers download.

Useful types (in `app.ts`):
- `PdfObject`: detected field bounding boxes.
- `Mapping`: form mapping metadata and optional radio/option info.
- `SandboxSection`: layout regions drawn by the user.
