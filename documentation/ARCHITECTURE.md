# Architecture

Frontend:
- Framework: Angular (see `frontend/src/app`).
- Entry: `frontend/src/main.ts`.
- Styles: `frontend/src/styles.css` and component styles in `frontend/src/app/app.css`.
- Main component: `frontend/src/app/app.ts` with template `frontend/src/app/app.html`.

Backend:
- Node/Express server: `server.js`.
- Serves the frontend build from `public/`.
- Handles uploads and serves uploaded PDFs from `uploads/`.

Data flow:
- The frontend loads a PDF into a canvas via `pdfjs-dist`.
- Mapping data and layout sections are kept in component state.
- The output PDF is produced in the browser using `pdf-lib`.
- The backend is primarily for file upload and static hosting.

Key folders:
- `frontend/`: Angular app (source code).
- `public/`: Built frontend assets (output of `npm run build` in `frontend/`).
- `uploads/`: Uploaded PDFs.
- `formio/`: Example form definition and submission JSON.
