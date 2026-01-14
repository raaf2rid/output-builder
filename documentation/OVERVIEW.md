# Overview

This project is a PDF output builder. Users load a PDF, select regions (header/footer/sections), map PDF fields to form data, and render a new PDF based on the selected layout and mappings.

Core user workflow:
1. Upload a PDF or load the sample.
2. Draw header/footer/sections in the layout panel.
3. Map PDF fields to form fields in the mapping panel.
4. Render the new PDF preview.
5. Export a filled PDF using the submission JSON.

Key UI areas:
- Left: PDF canvas with overlays for header/footer/sections and mapped fields.
- Middle: New PDF preview (rendered output).
- Right: Layout + mapping controls.

Primary features:
- PDF annotation detection and manual region selection.
- Layout blocks (section/repeat/hide/spacer) with stacking on output.
- Form mapping including option/radio handling.
- Rendered PDF output and export using submission JSON.
