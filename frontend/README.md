# Project Sentinel — Frontend Operations Console

React + Vite + TypeScript + Tailwind CSS + Recharts operations console for **Project Sentinel (TRIVORA 2026)**.

## Local Development

```bash
npm install
npm run dev
```

Set `VITE_API_BASE_URL` in `.env` (defaults to `http://localhost:5000/api` if omitted).

## Scripts

- `npm run dev` — Start Vite dev server on port `5173`
- `npm run build` — Type-check (`tsc -b`) and build production bundle to `dist/`
- `npm run typecheck` — Run TypeScript type check without emitting files
- `npm test` — Run Vitest + Testing Library unit tests
