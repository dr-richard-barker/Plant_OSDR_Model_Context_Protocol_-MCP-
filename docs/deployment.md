# Deployment

## GitHub Pages showcase

The `Deploy GitHub Pages` workflow builds the Vite frontend and publishes `dist/` whenever a commit is pushed to `main`. It can also be started manually from the repository's **Actions** tab.

1. In **Settings → Pages**, set the build and deployment source to **GitHub Actions**.
2. Push the workflow and site changes to `main` (or run the workflow manually).
3. Check the workflow run in **Actions**. After its deploy job succeeds, the site is available at [the project Pages URL](https://dr-richard-barker.github.io/Plant_OSDR_Model_Context_Protocol_-MCP-/).

The Pages build sets `GITHUB_PAGES=true`, so Vite prefixes bundled assets with the project-site path. Local builds keep the default `/` base path.

### What works on Pages

The static site includes the bundled starter graph and the client-side explorer. Search, graph inspection and visualization, importing graph JSON, and client-side exports do not need the Express server.

### What needs the full app server

GitHub Pages cannot run the Express backend in `server.ts`. The following features call its `/api/...` routes and will not work on the static showcase:

- Live NASA OSDR catalog and study metadata lookups
- OSDR microbiome file discovery and downloads
- GO and KEGG enrichment
- The Gemini natural-language graph assistant

To use these integrations, run or deploy the full Node.js app with the Express server. Configure `GEMINI_API_KEY` as a server-side environment secret to enable Gemini; never expose it in a static frontend build. The current Pages workflow intentionally does not copy secrets into the browser bundle.

## Local development

```sh
bun install --frozen-lockfile
bun run dev
```

For a production server build, run `bun run build` and start the application with `bun run start` in an environment that supports the Express server and required environment variables.
