# Development

Prerequisites:
- Node.js (LTS recommended)
- npm

Install dependencies:
- Frontend: `cd frontend` then `npm install`
- Backend: from repo root run `npm install`

Run locally:
1. Frontend dev server:
   - `cd frontend`
   - `npm start`
   - Opens at http://localhost:4200

2. Backend server:
   - From repo root: `npm start`
   - Serves built frontend from `public/`

Build frontend:
- `cd frontend`
- `npm run build`
- Build output goes into `public/` (served by backend)

Common files:
- `frontend/src/app/app.ts`: main app logic
- `frontend/src/app/app.html`: UI template
- `frontend/src/styles.css`: global styles
- `server.js`: backend server

Notes:
- Uploaded PDFs are stored in `uploads/`.
- Sample form JSON is in `formio/`.
