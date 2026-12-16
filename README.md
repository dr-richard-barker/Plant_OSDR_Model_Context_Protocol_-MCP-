# SPOKE-Plant-GeneLab Explorer

An interactive knowledge-graph explorer for plant and crop spaceflight multi-omics. The starter graph connects NASA OSDR/GeneLab studies with plant anatomy, experimental conditions, gene expression, and orthology information.

## Explore the showcase

Once GitHub Pages is enabled for this repository, the showcase will be available at:

**https://dr-richard-barker.github.io/Plant_OSDR_Model_Context_Protocol_-MCP-/**

The static showcase opens with a built-in reference graph. You can search and filter nodes, inspect graph entities and relationships, change the visualization layout, import a graph JSON file, and export the graph or a summary report.

> **Static-site limitations:** GitHub Pages serves static files and does not run this project's Express API. Live OSDR catalog and study lookups, microbiome downloads, GO/KEGG enrichment, and the Gemini assistant therefore require the full app server and are not available on the Pages showcase. See [Deployment](docs/deployment.md) for details.

## Run the full app locally

Requirements: [Bun](https://bun.sh/) and a Gemini API key if you want to use the natural-language assistant.

```sh
bun install --frozen-lockfile
cp .env.example .env
# Set GEMINI_API_KEY in .env to enable the Gemini assistant.
bun run dev
```

Open the local URL printed by the development server. The Express/Vite server provides the API routes used for OSDR metadata, enrichment, and Gemini queries. Keep `.env` private; never put API keys in frontend code or GitHub Pages settings.

## Technology

React, TypeScript, Vite, Tailwind CSS, and Cytoscape.js; server-side integrations use Express and the Gemini API. See [Deployment](docs/deployment.md) for the Pages workflow and the distinction between the static showcase and full server deployment.
