# The O'Rica Menus

A static site: a landing page with three menus (Restaurant, Cafe, Beverages), shown in an on-site viewer at `menu.html#restaurant`, `#cafe` and `#beverages`.

## How the menus are stored

Each menu is a set of WebP page images, not a PDF, so it loads fast and there's no PDF to download:

- `menus/restaurant/`, `menus/cafe/`, `menus/beverages/`: one `page-NN.webp` per PDF page
- `assets/menus.js`: the list of pages and their sizes that the viewer reads

To update a menu, render the new PDF's pages to WebP (about 1400px wide), replace that menu's folder, and update its entry in `assets/menus.js`. The original PDFs are kept outside this repo.

## Run locally

```bash
npx serve .
```

## Deploy

Pushing to `main` deploys automatically on Vercel (framework preset: **Other**, no build step).
