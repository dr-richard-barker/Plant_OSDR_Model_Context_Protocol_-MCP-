import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { parseProcessedMicrobiomeTable } from './src/utils/microbiomeParser.ts';
import type { MicrobiomeDatasetResponse, MicrobiomeFileInfo } from './src/types/graph.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to use the Natural-Language Graph Assistant.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface CompactNode {
  id: string;
  label: string;
  layer: string;
  curie?: string;
  name?: string;
  symbol?: string;
  organism?: string;
  hardware?: string;
}

interface CompactEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  log2fc?: number;
  adj_p?: number;
  anatomy?: string;
  anatomy_curie?: string;
  contrast?: string;
  orthology_source?: string;
  sequence_identity?: number;
}

const OSDR_API_BASE = 'https://visualization.osdr.nasa.gov/biodata/api/v2';
const OSDR_ACCESSION_RE = /^OSD-\d{1,6}$/;
const KEGG_API_BASE = 'https://rest.kegg.jp';
const GPROFILER_API_URL = 'https://biit.cs.ut.ee/gprofiler/api/gost/profile/';
const AGI_LOCUS_RE = /^AT[1-5MC]G\d{5}$/i;
const GO_TERM_RE = /^GO:\d{7}$/;
const PLANT_ORGANISM_RE =
  /arabidopsis|solanum|brassica|oryza|triticum|zea\b|lactuca|glycine|ceratopteris|physcomitrella|brachypodium|capsicum|raphanus|pisum|nicotiana|mizuna|tomato|lettuce|plant|chlamydomonas|marchantia|medicago|vigna|citrus|populus|pinus|malus|phaseolus|hordeum|avena|spinacia/i;
const MICROBIOME_RE =
  /microbiot|microbiom|metagenom|amplicon|16s|its\b|bacteri|fungi|archaea|rhizosphere|phyllosphere|swab|biofilm|microbe|microbial/i;
const ALLOWED_OSDR_DOWNLOAD_HOSTS = new Set(['osdr.nasa.gov', 'visualization.osdr.nasa.gov']);
const MAX_MICROBIOME_FILE_BYTES = 15 * 1024 * 1024; // 15 MB safety limit

interface KeggAthIndex {
  fetchedAt: number;
  pathwayNames: Map<string, string>;
  pathwayGenes: Map<string, Set<string>>;
  genePathways: Map<string, Set<string>>;
  backgroundSize: number;
}

let keggAthCache: KeggAthIndex | null = null;
const KEGG_TTL_MS = 6 * 60 * 60 * 1000;

interface GoCacheEntry {
  fetchedAt: number;
  payload: unknown;
}
const goEnrichCache = new Map<string, GoCacheEntry>();
const GO_CACHE_TTL_MS = 30 * 60 * 1000;
const GO_CACHE_MAX_ENTRIES = 100;

// Lanczos approximation for log-gamma to compute exact hypergeometric p-values without overflow
function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) {
    x += p[i] / (zm1 + i);
  }
  const t = zm1 + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

// Exact upper-tail hypergeometric p-value: P(X >= k)
function hypergeometricPValue(N: number, K: number, n: number, k: number): number {
  const maxX = Math.min(K, n);
  if (k <= 0) return 1;
  if (k > maxX) return 0;
  const denom = logChoose(N, n);
  let pSum = 0;
  for (let x = k; x <= maxX; x++) {
    const logP = logChoose(K, x) + logChoose(N - K, n - x) - denom;
    pSum += Math.exp(logP);
  }
  return Math.min(1, Math.max(0, pSum));
}

async function getKeggAthIndex(): Promise<KeggAthIndex> {
  if (keggAthCache && Date.now() - keggAthCache.fetchedAt < KEGG_TTL_MS) {
    return keggAthCache;
  }

  const [linkResp, listResp] = await Promise.all([
    fetch(`${KEGG_API_BASE}/link/pathway/ath`, { signal: AbortSignal.timeout(12000) }),
    fetch(`${KEGG_API_BASE}/list/pathway/ath`, { signal: AbortSignal.timeout(12000) }),
  ]);

  if (!linkResp.ok || !listResp.ok) {
    throw new Error(
      `KEGG REST API returned HTTP ${linkResp.status}/${listResp.status} for Arabidopsis pathways.`
    );
  }

  const [linkText, listText] = await Promise.all([linkResp.text(), listResp.text()]);

  const pathwayNames = new Map<string, string>();
  for (const line of listText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [rawId, rawName] = trimmed.split('\t');
    if (!rawId || !rawName) continue;
    const id = rawId.replace(/^path:/, '').trim();
    const cleanName = rawName.replace(/\s*-\s*Arabidopsis thaliana\s*\(thale cress\)\s*$/i, '').trim();
    pathwayNames.set(id, cleanName);
  }

  const pathwayGenes = new Map<string, Set<string>>();
  const genePathways = new Map<string, Set<string>>();

  for (const line of linkText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [rawGene, rawPath] = trimmed.split('\t');
    if (!rawGene || !rawPath) continue;
    const geneId = rawGene.replace(/^ath:/i, '').trim().toUpperCase();
    const pathId = rawPath.replace(/^path:/i, '').trim();
    if (!geneId || !pathId) continue;

    if (!pathwayGenes.has(pathId)) pathwayGenes.set(pathId, new Set());
    pathwayGenes.get(pathId)!.add(geneId);

    if (!genePathways.has(geneId)) genePathways.set(geneId, new Set());
    genePathways.get(geneId)!.add(pathId);
  }

  keggAthCache = {
    fetchedAt: Date.now(),
    pathwayNames,
    pathwayGenes,
    genePathways,
    backgroundSize: genePathways.size,
  };
  return keggAthCache;
}

interface OsdrCatalogItem {
  accession: string;
  organisms: string[];
  materials: string[];
  isPlant: boolean;
  isMicrobiome: boolean;
}

let catalogCache: { fetchedAt: number; items: OsdrCatalogItem[] } | null = null;
const CATALOG_TTL_MS = 15 * 60 * 1000;

interface MicrobiomeCacheEntry {
  fetchedAt: number;
  payload: MicrobiomeDatasetResponse;
}
const microbiomeCache = new Map<string, MicrobiomeCacheEntry>();
const MICROBIOME_CACHE_TTL_MS = 30 * 60 * 1000;
const MICROBIOME_CACHE_MAX_ENTRIES = 30;

function joinFieldValue(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    return Array.from(
      new Set(
        val
          .map((item) => joinFieldValue(item))
          .filter((s) => s.length > 0)
      )
    ).join(', ');
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.name) {
      const start = obj['start date'] ? String(obj['start date']).trim() : '';
      const end = obj['end date'] ? String(obj['end date']).trim() : '';
      const dates = start && end ? ` (${start} – ${end})` : start ? ` (${start})` : '';
      return `${String(obj.name).trim()}${dates}`;
    }
    return Object.values(obj)
      .map((v) => joinFieldValue(v))
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function toStringList(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) {
    return Array.from(new Set(val.map((v) => joinFieldValue(v)).filter(Boolean)));
  }
  const single = joinFieldValue(val);
  return single ? [single] : [];
}

function inferOntologiesFromOsdr(meta: {
  title: string;
  description: string;
  materialType: string;
  factorNames: string[];
  hardware: string;
  flightProgram: string;
  projectType: string;
}) {
  const text = [
    meta.title,
    meta.description,
    meta.materialType,
    meta.factorNames.join(' '),
    meta.hardware,
    meta.flightProgram,
    meta.projectType,
  ]
    .join(' ')
    .toLowerCase();

  const suggestions: Array<{
    id: string;
    curie: string;
    name: string;
    layer: 'Anatomy' | 'Factor';
    relation: 'PERFORMED_ON_SpA' | 'EXPOSED_TO_SeF';
    ontology: string;
    reason: string;
  }> = [];

  // Plant Ontology (PO) mapping
  if (/\broot|roots|rhizosphere|root tip\b/i.test(text)) {
    suggestions.push({
      id: 'PO:0025025',
      curie: 'PO:0025025',
      name: 'root',
      layer: 'Anatomy',
      relation: 'PERFORMED_ON_SpA',
      ontology: 'Plant Ontology (PO)',
      reason: 'Matched root anatomy in OSDR metadata',
    });
  }
  if (/\bleaf|leaves|rosette|foliar|cotyledon\b/i.test(text)) {
    suggestions.push({
      id: 'PO:0025034',
      curie: 'PO:0025034',
      name: 'leaf',
      layer: 'Anatomy',
      relation: 'PERFORMED_ON_SpA',
      ontology: 'Plant Ontology (PO)',
      reason: 'Matched leaf/rosette anatomy in OSDR metadata',
    });
  }
  if (/\bhypocotyl\b/i.test(text)) {
    suggestions.push({
      id: 'PO:0020100',
      curie: 'PO:0020100',
      name: 'hypocotyl',
      layer: 'Anatomy',
      relation: 'PERFORMED_ON_SpA',
      ontology: 'Plant Ontology (PO)',
      reason: 'Matched hypocotyl anatomy in OSDR metadata',
    });
  }
  if (/\bshoot|stem|aerial\b/i.test(text)) {
    suggestions.push({
      id: 'PO:0009006',
      curie: 'PO:0009006',
      name: 'shoot system',
      layer: 'Anatomy',
      relation: 'PERFORMED_ON_SpA',
      ontology: 'Plant Ontology (PO)',
      reason: 'Matched shoot system anatomy in OSDR metadata',
    });
  }
  if (/\bseedling|whole plant|whole organism\b/i.test(text) && suggestions.length === 0) {
    suggestions.push({
      id: 'PO:0000003',
      curie: 'PO:0000003',
      name: 'whole plant',
      layer: 'Anatomy',
      relation: 'PERFORMED_ON_SpA',
      ontology: 'Plant Ontology (PO)',
      reason: 'Matched whole seedling/plant material in OSDR metadata',
    });
  }

  // PECO Exposure Factor mapping
  if (/\bspaceflight|space flight|iss|international space station|orbital|shuttle\b/i.test(text)) {
    suggestions.push({
      id: 'PECO:0007256',
      curie: 'PECO:0007256',
      name: 'spaceflight exposure',
      layer: 'Factor',
      relation: 'EXPOSED_TO_SeF',
      ontology: 'Plant Experimental Conditions Ontology (PECO)',
      reason: 'Matched ISS / spaceflight exposure in OSDR metadata',
    });
  }
  if (/\bmicrogravity|spaceflight|space flight|0g|weightlessness|clinostat|rpm\b/i.test(text)) {
    suggestions.push({
      id: 'PECO:0007144',
      curie: 'PECO:0007144',
      name: 'microgravity exposure',
      layer: 'Factor',
      relation: 'EXPOSED_TO_SeF',
      ontology: 'Plant Experimental Conditions Ontology (PECO)',
      reason: 'Matched microgravity / gravitational factor in OSDR metadata',
    });
  }
  if (/\bbric|canister|pdfu\b/i.test(text)) {
    suggestions.push({
      id: 'PECO:0007147',
      curie: 'PECO:0007147',
      name: 'enclosed hardware / dark canister exposure',
      layer: 'Factor',
      relation: 'EXPOSED_TO_SeF',
      ontology: 'Plant Experimental Conditions Ontology (PECO)',
      reason: 'Matched BRIC / canister hardware in OSDR metadata',
    });
  }
  if (/\bled|red light|blue light|light|photoperiod|veggie|emcs|illuminat\b/i.test(text)) {
    suggestions.push({
      id: 'PECO:0007373',
      curie: 'PECO:0007373',
      name: 'artificial light regime exposure',
      layer: 'Factor',
      relation: 'EXPOSED_TO_SeF',
      ontology: 'Plant Experimental Conditions Ontology (PECO)',
      reason: 'Matched light / LED / Veggie regime in OSDR metadata',
    });
  }
  if (/\bradiation|ionizing|cosmic|gamma|proton|hze\b/i.test(text)) {
    suggestions.push({
      id: 'PECO:0007072',
      curie: 'PECO:0007072',
      name: 'radiation exposure',
      layer: 'Factor',
      relation: 'EXPOSED_TO_SeF',
      ontology: 'Plant Experimental Conditions Ontology (PECO)',
      reason: 'Matched ionizing / cosmic radiation factor in OSDR metadata',
    });
  }

  return suggestions;
}

function parseAccessionNumber(accession: string): number {
  const m = accession.match(/OSD-(\d+)/i);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

async function fetchOsdrCatalog(): Promise<OsdrCatalogItem[]> {
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_TTL_MS) {
    return catalogCache.items;
  }

  const byId = new Map<string, { organisms: Set<string>; materials: Set<string> }>();

  // Fetch full list of accessions + organism/material annotations in parallel
  const [datasetsResp, queryResp] = await Promise.allSettled([
    fetch(`${OSDR_API_BASE}/datasets/?format=json`, { signal: AbortSignal.timeout(12000) }),
    fetch(
      `${OSDR_API_BASE}/query/metadata/?id.accession&study.characteristics.organism&study.characteristics.material%20type&format=json.records`,
      { signal: AbortSignal.timeout(15000) }
    ),
  ]);

  if (datasetsResp.status === 'fulfilled' && datasetsResp.value.ok) {
    const datasetsJson = (await datasetsResp.value.json()) as Record<string, unknown>;
    for (const acc of Object.keys(datasetsJson)) {
      if (OSDR_ACCESSION_RE.test(acc) && !byId.has(acc)) {
        byId.set(acc, { organisms: new Set(), materials: new Set() });
      }
    }
  }

  if (queryResp.status === 'fulfilled' && queryResp.value.ok) {
    const rows = (await queryResp.value.json()) as Array<Record<string, unknown>>;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const acc = typeof row['id.accession'] === 'string' ? row['id.accession'].trim() : '';
        if (!OSDR_ACCESSION_RE.test(acc)) continue;
        if (!byId.has(acc)) {
          byId.set(acc, { organisms: new Set(), materials: new Set() });
        }
        const entry = byId.get(acc)!;
        const org =
          typeof row['study.characteristics.organism'] === 'string'
            ? row['study.characteristics.organism'].trim()
            : '';
        const mat =
          typeof row['study.characteristics.material type'] === 'string'
            ? row['study.characteristics.material type'].trim()
            : '';
        if (org) entry.organisms.add(org);
        if (mat) entry.materials.add(mat);
      }
    }
  }

  if (byId.size === 0) {
    throw new Error('Unable to load dataset catalog from NASA OSDR Biodata API.');
  }

  const items: OsdrCatalogItem[] = Array.from(byId.entries())
    .map(([accession, data]) => {
      const organisms = Array.from(data.organisms);
      const materials = Array.from(data.materials);
      const isPlant = organisms.some((o) => PLANT_ORGANISM_RE.test(o));
      const isMicrobiome =
        organisms.some((o) => MICROBIOME_RE.test(o)) ||
        materials.some((m) => MICROBIOME_RE.test(m));
      return { accession, organisms, materials, isPlant, isMicrobiome };
    })
    .sort((a, b) => parseAccessionNumber(a.accession) - parseAccessionNumber(b.accession));

  catalogCache = { fetchedAt: Date.now(), items };
  return items;
}

function classifyProcessedMicrobiomeFile(
  filename: string,
  downloadUrl?: string
): (MicrobiomeFileInfo & { priority: number }) | null {
  if (/\.(zip|gz|biom|fastq|fq|fasta|fa|bam|sam|pdf|png|jpg|html|rds|rdata)$/i.test(filename)) {
    return null;
  }
  if (/taxonomy[-_]and[-_]counts\.tsv$/i.test(filename)) {
    const marker = /16s/i.test(filename)
      ? '16S'
      : /its/i.test(filename)
      ? 'ITS'
      : /18s/i.test(filename)
      ? '18S'
      : 'Amplicon';
    const priority = marker === '16S' ? 1 : marker === 'ITS' ? 2 : 3;
    return { filename, pipeline: 'amplicon', marker, downloadUrl, priority };
  }
  if (/metaphlan.*taxonomy.*\.tsv$/i.test(filename)) {
    return { filename, pipeline: 'metagenomics', marker: 'MetaPhlAn', downloadUrl, priority: 4 };
  }
  return null;
}

async function fetchBoundedText(urlStr: string, maxBytes: number): Promise<string> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' || !ALLOWED_OSDR_DOWNLOAD_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked download from untrusted host.');
  }
  const resp = await fetch(parsed.toString(), { signal: AbortSignal.timeout(20000) });
  if (!resp.ok) {
    throw new Error(`OSDR file download returned HTTP ${resp.status}.`);
  }
  const contentLen = Number(resp.headers.get('content-length') || '0');
  if (contentLen > maxBytes) {
    throw new Error('Processed microbiome file exceeds 15 MB size limit.');
  }
  const reader = resp.body?.getReader();
  if (!reader) {
    const text = await resp.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('Processed microbiome file exceeds 15 MB size limit.');
    }
    return text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        reader.cancel().catch(() => undefined);
        throw new Error('Processed microbiome file exceeds 15 MB size limit.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Live NASA OSDR Catalog Proxy
  app.get('/api/osdr/catalog', async (_req, res) => {
    try {
      const items = await fetchOsdrCatalog();
      res.json({
        source: `${OSDR_API_BASE}/datasets/`,
        total: items.length,
        plantCount: items.filter((i) => i.isPlant).length,
        microbiomeCount: items.filter((i) => i.isMicrobiome).length,
        studies: items,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to reach NASA OSDR API.';
      console.error('OSDR catalog error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // Live NASA OSDR Study Metadata Proxy
  app.get('/api/osdr/study/:accession', async (req, res) => {
    try {
      const raw = String(req.params.accession || '').trim().toUpperCase();
      const normalized = /^\d{1,6}$/.test(raw) ? `OSD-${raw}` : raw;

      if (!OSDR_ACCESSION_RE.test(normalized)) {
        res.status(400).json({
          error: 'Invalid OSDR accession format. Expected an accession such as OSD-120 or OSD-38.',
        });
        return;
      }

      const upstreamUrl = `${OSDR_API_BASE}/dataset/${encodeURIComponent(normalized)}/metadata/?format=json`;
      const upstream = await fetch(upstreamUrl, { signal: AbortSignal.timeout(12000) });

      if (upstream.status === 404) {
        res.status(404).json({ error: `Study ${normalized} was not found in the NASA OSDR API.` });
        return;
      }
      if (!upstream.ok) {
        res
          .status(502)
          .json({ error: `NASA OSDR API returned HTTP ${upstream.status} for ${normalized}.` });
        return;
      }

      const payload = (await upstream.json()) as Record<string, { metadata?: Record<string, unknown> }>;
      const meta = payload?.[normalized]?.metadata;
      if (!meta || typeof meta !== 'object') {
        res.status(404).json({ error: `No metadata block available for ${normalized}.` });
        return;
      }

      const title = joinFieldValue(meta['study title']) || normalized;
      const description = joinFieldValue(meta['study description']);
      const organism = joinFieldValue(meta.organism);
      const mission = joinFieldValue(meta.mission);
      const hardware =
        joinFieldValue(meta['experiment platform']) ||
        joinFieldValue(meta['study assay technology platform']);
      const assay = joinFieldValue(meta['study assay technology type']);
      const flightProgram = joinFieldValue(meta['flight program']);
      const identifiers = joinFieldValue(meta.identifiers);
      const projectType = joinFieldValue(meta['project type']);
      const managingCenter = joinFieldValue(meta['managing nasa center']);
      const materialType = joinFieldValue(meta['material type']);
      const factorNames = toStringList(meta['study factor name']);
      const publicationTitle = joinFieldValue(meta['study publication title']);
      const fundingAgency = joinFieldValue(meta['study funding agency']);

      let releaseDate = '';
      if (typeof meta['study public release date'] === 'number' && meta['study public release date'] > 0) {
        releaseDate = new Date(meta['study public release date'] * 1000).toISOString().slice(0, 10);
      } else {
        releaseDate = joinFieldValue(meta['study public release date']);
      }

      const metadataFields: Record<string, string> = {};
      if (identifiers) metadataFields.Identifiers = identifiers;
      if (flightProgram) metadataFields.Flight_Program = flightProgram;
      if (projectType) metadataFields.Project_Type = projectType;
      if (materialType) metadataFields.Material_Type = materialType;
      if (factorNames.length > 0) metadataFields.Study_Factors = factorNames.join(', ');
      if (managingCenter) metadataFields.Managing_Center = managingCenter;
      if (releaseDate) metadataFields.Release_Date = releaseDate;
      if (publicationTitle) metadataFields.Publication = publicationTitle;
      if (fundingAgency) metadataFields.Funding_Agency = fundingAgency;

      const suggestedOntologies = inferOntologiesFromOsdr({
        title,
        description,
        materialType,
        factorNames,
        hardware,
        flightProgram,
        projectType,
      });

      res.json({
        accession: normalized,
        title,
        description,
        organism,
        mission,
        hardware,
        assay,
        flightProgram,
        identifiers,
        projectType,
        managingCenter,
        materialType,
        factorNames,
        publicationTitle,
        releaseDate,
        fundingAgency,
        externalUrl: `https://osdr.nasa.gov/bio/repo/data/studies/${normalized}`,
        metadataFields,
        suggestedOntologies,
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to fetch study metadata from NASA OSDR API.';
      console.error('OSDR study metadata error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // Live NASA OSDR Processed Microbiome Taxonomy & Abundance Proxy
  app.get('/api/osdr/microbiome/:accession', async (req, res) => {
    try {
      const raw = String(req.params.accession || '').trim().toUpperCase();
      const normalized = /^\d{1,6}$/.test(raw) ? `OSD-${raw}` : raw;

      if (!OSDR_ACCESSION_RE.test(normalized)) {
        res.status(400).json({ error: 'Invalid OSDR accession format (e.g. OSD-26 or OSD-65).' });
        return;
      }

      const requestedFile = typeof req.query.file === 'string' ? req.query.file.trim() : '';
      const cacheKey = `${normalized}:${requestedFile || '__default__'}`;
      const cached = microbiomeCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < MICROBIOME_CACHE_TTL_MS) {
        res.json(cached.payload);
        return;
      }

      const filesUrl = `${OSDR_API_BASE}/dataset/${encodeURIComponent(normalized)}/files/?format=json`;
      const filesResp = await fetch(filesUrl, { signal: AbortSignal.timeout(12000) });
      if (filesResp.status === 404) {
        res.json({
          accession: normalized,
          availableFiles: [],
          selectedFile: null,
          pipeline: 'amplicon',
          featureCount: 0,
          sampleCount: 0,
          displayedSampleCount: 0,
          availableRanks: [],
          diversity: [],
          ranks: {},
          note: `No file listing found for ${normalized} on NASA OSDR.`,
        } satisfies MicrobiomeDatasetResponse);
        return;
      }
      if (!filesResp.ok) {
        throw new Error(`NASA OSDR files API returned HTTP ${filesResp.status} for ${normalized}.`);
      }

      const filesJson = (await filesResp.json()) as Record<
        string,
        { files?: Record<string, { URL?: string; REST_URL?: string }> }
      >;
      const filesMap = filesJson?.[normalized]?.files || {};

      const candidates: Array<MicrobiomeFileInfo & { priority: number }> = [];
      for (const [fname, meta] of Object.entries(filesMap)) {
        const classified = classifyProcessedMicrobiomeFile(fname, meta?.URL);
        if (classified && classified.downloadUrl) {
          candidates.push(classified);
        }
      }
      candidates.sort((a, b) => a.priority - b.priority || a.filename.localeCompare(b.filename));

      const availableFiles: MicrobiomeFileInfo[] = candidates.map(({ priority: _p, ...rest }) => rest);

      if (availableFiles.length === 0) {
        const emptyPayload: MicrobiomeDatasetResponse = {
          accession: normalized,
          availableFiles: [],
          selectedFile: null,
          pipeline: 'amplicon',
          featureCount: 0,
          sampleCount: 0,
          displayedSampleCount: 0,
          availableRanks: [],
          diversity: [],
          ranks: {},
          note: `No processed GeneLab amplicon (taxonomy-and-counts.tsv) or MetaPhlAn tables found for ${normalized}.`,
        };
        if (microbiomeCache.size >= MICROBIOME_CACHE_MAX_ENTRIES) {
          const oldest = microbiomeCache.keys().next().value;
          if (oldest) microbiomeCache.delete(oldest);
        }
        microbiomeCache.set(cacheKey, { fetchedAt: Date.now(), payload: emptyPayload });
        res.json(emptyPayload);
        return;
      }

      // Strictly match requested file against the verified OSDR file list
      const selectedFile = requestedFile
        ? availableFiles.find((f) => f.filename === requestedFile)
        : availableFiles[0];
      if (!selectedFile) {
        res.status(404).json({
          error: `Requested processed microbiome file was not found in ${normalized}.`,
        });
        return;
      }

      const rawText = await fetchBoundedText(selectedFile.downloadUrl!, MAX_MICROBIOME_FILE_BYTES);
      const parsed = parseProcessedMicrobiomeTable(
        rawText,
        normalized,
        selectedFile,
        availableFiles
      );

      if (microbiomeCache.size >= MICROBIOME_CACHE_MAX_ENTRIES) {
        const oldest = microbiomeCache.keys().next().value;
        if (oldest) microbiomeCache.delete(oldest);
      }
      microbiomeCache.set(cacheKey, { fetchedAt: Date.now(), payload: parsed });

      res.json(parsed);
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to load processed microbiome data from NASA OSDR.';
      console.error('OSDR microbiome error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // Live KEGG Pathway Enrichment Endpoint (Arabidopsis thaliana / TAIR10 hubs)
  app.post('/api/kegg/enrich', async (req, res) => {
    try {
      const body = req.body as { genes?: unknown };
      if (!Array.isArray(body?.genes)) {
        res.status(400).json({ error: 'Expected a genes array of TAIR10 AGI locus identifiers.' });
        return;
      }

      const cleanGenes = Array.from(
        new Set(
          body.genes
            .map((g) => String(g || '').trim().toUpperCase())
            .filter((g) => AGI_LOCUS_RE.test(g))
        )
      ).slice(0, 500);

      if (cleanGenes.length === 0) {
        res.json({
          organism: 'Arabidopsis thaliana (ath)',
          inputCount: 0,
          annotatedInputCount: 0,
          backgroundSize: 0,
          pathways: [],
        });
        return;
      }

      const index = await getKeggAthIndex();
      const annotatedInputs = cleanGenes.filter((g) => index.genePathways.has(g));
      const n = annotatedInputs.length;
      const N = index.backgroundSize;

      if (n === 0 || N === 0) {
        res.json({
          organism: 'Arabidopsis thaliana (ath)',
          inputCount: cleanGenes.length,
          annotatedInputCount: 0,
          backgroundSize: N,
          pathways: [],
        });
        return;
      }

      const candidateMap = new Map<string, string[]>();
      for (const gene of annotatedInputs) {
        const paths = index.genePathways.get(gene);
        if (!paths) continue;
        for (const pathId of paths) {
          if (!candidateMap.has(pathId)) candidateMap.set(pathId, []);
          candidateMap.get(pathId)!.push(gene);
        }
      }

      const rawHits = Array.from(candidateMap.entries()).map(([pathwayId, matchedGenes]) => {
        const K = index.pathwayGenes.get(pathwayId)?.size ?? matchedGenes.length;
        const k = matchedGenes.length;
        const pValue = hypergeometricPValue(N, K, n, k);
        const foldEnrichment = K > 0 && n > 0 ? (k / n) / (K / N) : 0;
        const safePathId = encodeURIComponent(pathwayId);
        const safeGeneParam = matchedGenes.map((g) => encodeURIComponent(g)).join('+');

        return {
          pathwayId,
          name: index.pathwayNames.get(pathwayId) || pathwayId,
          overlapCount: k,
          pathwaySize: K,
          queryAnnotatedCount: n,
          backgroundSize: N,
          foldEnrichment: Number(foldEnrichment.toFixed(2)),
          pValue,
          fdr: pValue,
          matchedGenes: matchedGenes.sort(),
          keggUrl: `https://www.genome.jp/pathway/${safePathId}+${safeGeneParam}`,
        };
      });

      // Sort by pValue ascending, then overlap count descending
      rawHits.sort((a, b) => {
        if (a.pValue !== b.pValue) return a.pValue - b.pValue;
        if (b.overlapCount !== a.overlapCount) return b.overlapCount - a.overlapCount;
        return b.foldEnrichment - a.foldEnrichment;
      });

      // Benjamini-Hochberg FDR adjustment across candidate pathways
      const m = rawHits.length;
      let runningMin = 1;
      for (let i = m - 1; i >= 0; i--) {
        const bh = Math.min(1, (rawHits[i].pValue * m) / (i + 1));
        runningMin = Math.min(runningMin, bh);
        rawHits[i].fdr = runningMin;
      }

      res.json({
        organism: 'Arabidopsis thaliana (ath)',
        inputCount: cleanGenes.length,
        annotatedInputCount: n,
        backgroundSize: N,
        pathways: rawHits.slice(0, 25),
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Failed to compute KEGG pathway enrichment.';
      console.error('KEGG enrichment error:', error);
      res.status(502).json({ error: msg });
    }
  });

  // Live Gene Ontology (GO:BP / GO:MF / GO:CC) Enrichment Endpoint (g:Profiler / Arabidopsis thaliana)
  const ALLOWED_GO_ASPECTS = new Set(['GO:BP', 'GO:MF', 'GO:CC'] as const);
  app.post('/api/go/enrich', async (req, res) => {
    try {
      const body = req.body as { genes?: unknown; aspect?: unknown };
      if (!Array.isArray(body?.genes)) {
        res.status(400).json({ error: 'Expected a genes array of TAIR10 AGI locus identifiers.' });
        return;
      }

      const rawAspect = typeof body.aspect === 'string' ? body.aspect.trim().toUpperCase() : 'GO:BP';
      const aspect: 'GO:BP' | 'GO:MF' | 'GO:CC' = ALLOWED_GO_ASPECTS.has(
        rawAspect as 'GO:BP' | 'GO:MF' | 'GO:CC'
      )
        ? (rawAspect as 'GO:BP' | 'GO:MF' | 'GO:CC')
        : 'GO:BP';

      const cleanGenes = Array.from(
        new Set(
          body.genes
            .map((g) => String(g || '').trim().toUpperCase())
            .filter((g) => AGI_LOCUS_RE.test(g))
        )
      )
        .sort()
        .slice(0, 500);

      if (cleanGenes.length === 0) {
        res.json({
          organism: 'Arabidopsis thaliana (TAIR10)',
          aspect,
          source: `g:Profiler ${aspect}`,
          inputCount: 0,
          annotatedInputCount: 0,
          backgroundSize: 0,
          terms: [],
        });
        return;
      }

      const cacheKey = `${aspect}:${cleanGenes.join(',')}`;
      const cached = goEnrichCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < GO_CACHE_TTL_MS) {
        res.json(cached.payload);
        return;
      }

      const upstream = await fetch(GPROFILER_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organism: 'athaliana',
          query: cleanGenes,
          sources: [aspect],
          user_threshold: 1.0,
          all_results: true,
          significance_threshold_method: 'fdr',
          no_evidences: false,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        throw new Error(`g:Profiler ${aspect} API returned HTTP ${upstream.status}.`);
      }

      const data = (await upstream.json()) as {
        result?: Array<{
          native?: string;
          name?: string;
          description?: string;
          p_value?: number;
          term_size?: number;
          query_size?: number;
          intersection_size?: number;
          effective_domain_size?: number;
          intersections?: string[][];
        }>;
        meta?: {
          genes_metadata?: {
            query?: {
              query_1?: {
                ensgs?: string[];
              };
            };
          };
        };
      };

      const ensgs = data?.meta?.genes_metadata?.query?.query_1?.ensgs ?? cleanGenes;
      const rawResults = Array.isArray(data?.result) ? data.result : [];

      let backgroundSize = 0;
      let annotatedInputCount = 0;

      const parsedTerms = rawResults
        .filter((item) => typeof item.native === 'string' && GO_TERM_RE.test(item.native))
        .map((item) => {
          const goId = item.native as string;
          const k = Number(item.intersection_size ?? 0);
          const K = Number(item.term_size ?? 0);
          const n = Number(item.query_size ?? ensgs.length);
          const N = Number(item.effective_domain_size ?? 0);
          const fdr = typeof item.p_value === 'number' ? item.p_value : 1;

          if (N > backgroundSize) backgroundSize = N;
          if (n > annotatedInputCount) annotatedInputCount = n;

          const matchedGenes: string[] = [];
          const evidenceSet = new Set<string>();
          if (Array.isArray(item.intersections)) {
            item.intersections.forEach((evidences, idx) => {
              if (Array.isArray(evidences) && evidences.length > 0 && ensgs[idx]) {
                const geneId = String(ensgs[idx]).trim().toUpperCase();
                if (AGI_LOCUS_RE.test(geneId)) {
                  matchedGenes.push(geneId);
                }
                evidences.forEach((code) => {
                  if (typeof code === 'string' && code.trim()) {
                    evidenceSet.add(code.trim());
                  }
                });
              }
            });
          }

          const foldEnrichment = K > 0 && n > 0 && N > 0 ? (k / n) / (K / N) : 0;
          const cleanDesc = String(item.description || '')
            .replace(/^"/, '')
            .replace(/"\s*\[[^\]]*\]\s*$/, '')
            .trim();

          return {
            goId,
            name: String(item.name || goId).trim(),
            description: cleanDesc,
            overlapCount: k,
            termSize: K,
            queryAnnotatedCount: n,
            backgroundSize: N,
            foldEnrichment: Number(foldEnrichment.toFixed(2)),
            fdr,
            matchedGenes: Array.from(new Set(matchedGenes)).sort(),
            evidenceCodes: Array.from(evidenceSet).sort(),
            amigoUrl: `https://amigo.geneontology.org/amigo/term/${encodeURIComponent(goId)}`,
          };
        })
        .filter((t) => t.overlapCount > 0 && t.matchedGenes.length > 0);

      // Sort by FDR ascending, then overlap count descending, then fold enrichment descending
      parsedTerms.sort((a, b) => {
        if (Math.abs(a.fdr - b.fdr) > 1e-12) return a.fdr - b.fdr;
        if (b.overlapCount !== a.overlapCount) return b.overlapCount - a.overlapCount;
        return b.foldEnrichment - a.foldEnrichment;
      });

      const payload = {
        organism: 'Arabidopsis thaliana (TAIR10)',
        aspect,
        source: `g:Profiler ${aspect}`,
        inputCount: cleanGenes.length,
        annotatedInputCount: annotatedInputCount || ensgs.length,
        backgroundSize,
        terms: parsedTerms.slice(0, 25),
      };

      if (goEnrichCache.size >= GO_CACHE_MAX_ENTRIES) {
        const oldestKey = goEnrichCache.keys().next().value;
        if (oldestKey) goEnrichCache.delete(oldestKey);
      }
      goEnrichCache.set(cacheKey, { fetchedAt: Date.now(), payload });

      res.json(payload);
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to compute Gene Ontology enrichment.';
      console.error('GO enrichment error:', error);
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/gemini/query', async (req, res) => {
    try {
      const { question, graph, role, history } = req.body as {
        question?: string;
        graph?: { nodes?: CompactNode[]; edges?: CompactEdge[] };
        role?: string;
        history?: Array<{ sender: 'user' | 'assistant'; text: string }>;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Please provide a natural-language graph question.' });
        return;
      }

      if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
        res.status(400).json({ error: 'Graph context (nodes and edges) is required.' });
        return;
      }

      const ai = getAiClient();

      // Cap graph payload gracefully for very large uploaded graph.json files
      const maxNodes = 400;
      const maxEdges = 800;
      const nodesSlice = graph.nodes.slice(0, maxNodes);
      const edgesSlice = graph.edges.slice(0, maxEdges);
      const validNodeIds = new Set(nodesSlice.map((n) => n.id));
      const validEdgeIds = new Set(edgesSlice.map((e) => e.id));

      const personaInstructions: Record<string, string> = {
        analyst:
          'Role: Spaceflight Multi-Omics Analyst. Focus on NASA OSDR differential expression patterns (log2FC, adj_p), PO tissue specificity, and PECO microgravity/hardware stress signatures.',
        pathway:
          'Role: KEGG Pathway & Orthology Curator. Emphasize TAIR10 gene hubs, cross-species crop ortholog conservation (IS_ORTHOLOG_OF_MGtG), and plant signaling/metabolic pathways (MAPK, hormone, flavonoid, cell wall).',
        designer:
          'Role: NASA OSDR Experimental Designer. Compare flight hardware platforms (BRIC, Veggie, APEX), exposure factors, assay gaps, and suggest follow-up OSDR studies or contrasts.',
      };
      const activePersona =
        personaInstructions[typeof role === 'string' ? role : 'analyst'] ??
        personaInstructions.analyst;

      const systemInstruction = [
        'You are the SPOKE-Plant-GeneLab Knowledge Graph Assistant, an expert in NASA Open Science Data Repository (OSDR) plant spaceflight multi-omics, Plant Ontology (PO), Plant Experimental Conditions Ontology (PECO), KEGG plant pathways, and TAIR10 cross-species orthology.',
        activePersona,
        'Analyze ONLY the provided knowledge graph JSON (nodes and edges) plus the ongoing multi-turn conversation history to answer the researcher question.',
        'CRITICAL RULES:',
        '1. Return ONLY exact node IDs that exist in graph.nodes inside highlightedNodeIds, and ONLY exact edge IDs that exist in graph.edges inside highlightedEdgeIds.',
        '2. Include connecting intermediate nodes and edges that substantiate the answer (for example, if asked about upregulated root genes under spaceflight, highlight the matching Study nodes, PO:0025025 root node, PECO:0007256 spaceflight node, the upregulated Gene/MGene nodes, and the exact PERFORMED_ON_SpA, EXPOSED_TO_SeF, MEASURED_DE, and IS_ORTHOLOG_OF_MGtG edges linking them).',
        '3. Check log2fc signs carefully: log2fc > 0 means upregulated; log2fc < 0 means downregulated. Cite exact log2fc and adj_p values in the summary and findings.',
        '4. Maintain continuity across follow-up questions in the conversation history (resolve pronouns like "those genes", "compare them", or "which pathways" using prior turns).',
        '5. Keep summary concise (2-4 clear scientific sentences) and return 2-8 structured matchingFindings for quick UI inspection.',
      ].join('\n');

      const graphContextJson = JSON.stringify({
        graph_stats: {
          total_nodes: graph.nodes.length,
          total_edges: graph.edges.length,
          truncated: graph.nodes.length > maxNodes || graph.edges.length > maxEdges,
        },
        nodes: nodesSlice,
        edges: edgesSlice,
      });

      const safeHistory = Array.isArray(history)
        ? history
            .filter(
              (m) =>
                m &&
                (m.sender === 'user' || m.sender === 'assistant') &&
                typeof m.text === 'string' &&
                m.text.trim().length > 0
            )
            .slice(-10)
        : [];

      const transcriptLines = safeHistory
        .map((m) => `${m.sender === 'user' ? 'Researcher' : 'Assistant'}: ${m.text.trim()}`)
        .join('\n');

      const userTurnText = [
        `Active SPOKE-Plant-GeneLab Knowledge Graph:\n${graphContextJson}`,
        transcriptLines ? `Conversation History:\n${transcriptLines}` : '',
        `Current Researcher Question: ${question.trim()}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: userTurnText,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description:
                  'Concise scientific answer citing exact study accessions, PO/PECO CURIEs, AGI/crop locus IDs, and log2FC/adj_p stats.',
              },
              highlightedNodeIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact node IDs from graph.nodes to highlight on the Cytoscape canvas.',
              },
              highlightedEdgeIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact edge IDs from graph.edges that support the answer.',
              },
              matchingFindings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: {
                      type: 'string',
                      description: 'Short label such as OSD-120 -> AT2G38470 (WRKY33)',
                    },
                    relation: {
                      type: 'string',
                      description: 'Edge relation or grouping, e.g. MEASURED_DE or IS_ORTHOLOG_OF_MGtG',
                    },
                    detail: {
                      type: 'string',
                      description: 'Quantitative evidence such as log2FC +2.91, adj_p 4.7e-9 (root)',
                    },
                    nodeIds: {
                      type: 'array',
                      items: { type: 'string' },
                      description: 'Related node IDs for focusing when clicked.',
                    },
                    edgeId: {
                      type: 'string',
                      description: 'Optional exact edge ID to inspect when clicked.',
                    },
                  },
                  required: ['title', 'relation', 'detail', 'nodeIds'],
                },
                description: 'Key matching edges or relationships summarized for interactive inspection.',
              },
            },
            required: ['summary', 'highlightedNodeIds', 'highlightedEdgeIds', 'matchingFindings'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response for this graph query.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        summary: string;
        highlightedNodeIds: string[];
        highlightedEdgeIds: string[];
        matchingFindings: Array<{
          title: string;
          relation: string;
          detail: string;
          nodeIds: string[];
          edgeId?: string;
        }>;
      };

      // Strictly filter IDs against the actual loaded graph
      const cleanNodeIds = Array.from(
        new Set((parsed.highlightedNodeIds || []).filter((id) => validNodeIds.has(id)))
      );
      const cleanEdgeIds = Array.from(
        new Set((parsed.highlightedEdgeIds || []).filter((id) => validEdgeIds.has(id)))
      );

      // Ensure edge endpoints are included in highlighted nodes for visual clarity
      const nodeIdSet = new Set(cleanNodeIds);
      for (const edge of edgesSlice) {
        if (cleanEdgeIds.includes(edge.id)) {
          nodeIdSet.add(edge.source);
          nodeIdSet.add(edge.target);
        }
      }

      const cleanFindings = (parsed.matchingFindings || []).map((f) => ({
        title: f.title,
        relation: f.relation,
        detail: f.detail,
        nodeIds: (f.nodeIds || []).filter((id) => validNodeIds.has(id)),
        edgeId: f.edgeId && validEdgeIds.has(f.edgeId) ? f.edgeId : undefined,
      }));

      res.json({
        question: question.trim(),
        summary: parsed.summary || 'Query completed.',
        highlightedNodeIds: Array.from(nodeIdSet),
        highlightedEdgeIds: cleanEdgeIds,
        matchingFindings: cleanFindings,
      });
    } catch (error: unknown) {
      const errObj = error as { status?: number; message?: string };
      console.error('Gemini graph query error:', error);
      const message =
        errObj?.message ||
        'Failed to query the Gemini API. Please check your GEMINI_API_KEY in Settings > Secrets.';
      const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SPOKE-Plant-GeneLab Explorer listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
