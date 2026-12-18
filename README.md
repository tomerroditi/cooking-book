# 🍳 The Cooking Book

A personal cooking book web app built on **Cloudflare Workers**, **D1** (SQLite) and **KV** (image storage). Organise recipes into books, upload photos, search and filter, and automatically scale ingredient quantities for any number of servings.

Live app (after first deploy): `https://cooking-book.<your-subdomain>.workers.dev`

## Features

- **Recipe books** — group recipes into colour-coded books; create your own.
- **Recipes** — title, description, photo, prep/cook time, difficulty, cuisine, category, ingredients, step-by-step method and tags.
- **Serving-size calculator** — set any target servings and every scalable ingredient recalculates instantly (fixed "to taste" items stay put).
- **Instant search** — results update as you type, across titles, ingredients, tags, descriptions and steps. Hebrew spelling variants (עגבניה / עגבנייה, niqqud, final letters, plurals) match, matches are highlighted, and each row says why it matched ("מצרך: שום").
- **Compact list or grid** — a dense list grouped by category (many recipes on one phone screen) or a card grid; sort by category, A–Z, quickest or newest. The choice is remembered.
- **Quick filters** — category chips with counts and one-tap status chips (הכנתי, לנסות, לא הצליח, חסרים פרטים); a filter sheet for book, tags, total time, difficulty and cuisine.
- **One-tap status** — mark a recipe "הכנתי" or "לנסות" from its page.
- **Fast adding** — a floating "+" button; paste a whole recipe and the form fills itself (title, servings, times, ingredients with quantities and units, steps, notes); typing "2 כוסות קמח" in one box splits it into amount, unit and name.
- **Android back button** — closes the open window, sheet or cooking mode instead of leaving the app.
- **Image upload** — photos are stored in Cloudflare KV and served through the Worker.
- **Full CRUD** — add / edit / delete books and recipes from the UI.
- **Hebrew, right to left** — the interface is in Hebrew and recipe text in either language lines up correctly.
- **Cooking mode** — one step at a time in large type, with the ingredient list beside it and the screen kept awake.
- **Timers** — any time in a step ("10 דקות", "שעה וחצי") becomes a button that starts a timer, with a sound when it ends.
- **Ingredient sections and notes** — group ingredients under headings ("לבצק", "למלית") and keep tips and sources with the recipe.
- **Copy ingredients** — copies the scaled shopping list to the clipboard.
- **Installable app (PWA)** — a web app manifest, icons and a service worker let you install the book on a phone's home screen. An "התקנה" button appears when the browser offers installing, and recipes you've opened stay readable without a connection.

## Architecture

| Layer      | Tech |
|------------|------|
| Runtime    | Cloudflare Workers (zero-dependency, native `fetch` handler) |
| Database   | Cloudflare D1 (`cooking-book-db`) |
| Images     | Cloudflare KV (`cooking-book-images`) |
| Frontend   | Vanilla JS SPA served via Workers Static Assets (`/public`) |

The Worker serves the API under `/api/*` and everything else from static assets, with a single-page-app fallback.

### API

| Method | Path | Purpose |
|--------|------|---------|
| GET    | `/api/books` | list books with recipe counts |
| POST   | `/api/books` | create a book |
| PUT/DELETE | `/api/books/:id` | update / delete a book |
| GET    | `/api/recipes` | list recipes, with ingredient names and step text for client-side search (`?q=&book=&cuisine=&category=&difficulty=&tag=&maxTime=`) |
| GET    | `/api/recipes/:id` | full recipe (`?servings=N` to scale) |
| POST   | `/api/recipes` | create a recipe (with ingredients, steps, tags) |
| PUT/DELETE | `/api/recipes/:id` | update / delete a recipe |
| PUT    | `/api/recipes/:id/tags` | replace a recipe's tags only (`{ tags: [...] }`) |
| GET    | `/api/meta` | distinct cuisines, categories and tags for filters |
| POST   | `/api/images` | upload an image (raw `image/*` body) → `{ key }` |
| GET    | `/api/images/:key` | serve an image from KV |

## Local development

```bash
npm install
npm run db:schema:local   # create tables in the local D1
npm run db:seed:local     # load sample recipes
npx wrangler d1 execute cooking-book-db --local --file=./db/recipes-from-claude.sql
npm run dev               # http://localhost:8787
```

### Database changes

`db/migrations/0001_notes_and_sections.sql` adds `recipes.notes` and `ingredients.section`.
`db/recipes-from-claude.sql` loads the "מתכונים מהשיחות" book (46 recipes). It replaces only that
book, so it is safe to run again.

```bash
npx wrangler d1 execute cooking-book-db --remote --file=./db/migrations/0001_notes_and_sections.sql
npx wrangler d1 execute cooking-book-db --remote --file=./db/recipes-from-claude.sql
```

## Deployment

Deployment is handled by **Cloudflare Workers Builds** (the repo is connected to the
Worker via Git). Every push to the branch triggers `npx wrangler deploy` on
Cloudflare's build runners — no API tokens or GitHub secrets required. The Worker has
no npm dependencies, so no build step is needed.

Recommended build settings (Workers & Pages → project → Settings → Builds):

| Setting | Value |
|---|---|
| Build command | `npm install` *(optional — the Worker has no dependencies)* |
| Deploy command | `npx wrangler deploy` |
| Root directory | *(blank — repo root, where `wrangler.toml` lives)* |

To deploy from your own machine instead:

```bash
npx wrangler login
npm run db:schema:remote
npm run db:seed:remote     # optional: sample data (already loaded in production)
npm run deploy
```

## Cloudflare resources (already provisioned)

- D1 database `cooking-book-db` — id `e74fba71-be7e-4466-a1aa-1f0597678302`
- KV namespace `cooking-book-images` — id `3db31edddb534a4f9cad93b78b4d36bb`

Bindings are declared in `wrangler.toml` (`DB`, `IMAGES`, `ASSETS`).
