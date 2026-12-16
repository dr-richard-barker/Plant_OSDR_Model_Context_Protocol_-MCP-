import {
  MicrobiomeDatasetResponse,
  MicrobiomeFileInfo,
  MicrobiomeRankSummary,
  MicrobiomeSampleDiversity,
  MicrobiomeTaxonStat,
  MicrobiomeTaxRank,
} from '../types/graph';

const RANK_ORDER: MicrobiomeTaxRank[] = ['phylum', 'class', 'order', 'family', 'genus', 'species'];
const META_PREFIX_TO_RANK: Record<string, MicrobiomeTaxRank> = {
  p__: 'phylum',
  c__: 'class',
  o__: 'order',
  f__: 'family',
  g__: 'genus',
  s__: 'species',
};

const MAX_DISPLAY_SAMPLES = 40;
const TOP_TAXA_COUNT = 8;

function cleanTaxonName(raw: string | undefined): string {
  if (!raw) return 'Unclassified';
  const cleaned = raw
    .trim()
    .replace(/^[dpcofgs]__/i, '')
    .replace(/_/g, ' ')
    .trim();
  if (
    !cleaned ||
    cleaned.toLowerCase() === 'na' ||
    cleaned.toLowerCase() === 'nan' ||
    cleaned.toLowerCase() === 'unclassified' ||
    cleaned.toLowerCase() === 'unknown' ||
    cleaned === '-'
  ) {
    return 'Unclassified';
  }
  return cleaned;
}

function detectDelimiter(headerLine: string): string {
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  return tabCount >= commaCount ? '\t' : ',';
}

function splitDelimitedLine(line: string, delim: string): string[] {
  if (delim === '\t') return line.split('\t');
  // Basic CSV split supporting quoted commas
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function buildRankSummary(
  rank: MicrobiomeTaxRank,
  sampleNames: string[],
  taxonTotalsBySample: Map<string, number[]>,
  sampleTotals: number[]
): MicrobiomeRankSummary | null {
  if (taxonTotalsBySample.size === 0 || sampleNames.length === 0) return null;

  const numSamples = sampleNames.length;
  const stats: MicrobiomeTaxonStat[] = [];

  // Convert raw/unnormalized values per sample to relative percentages (0-100%)
  const pctMatrix = new Map<string, number[]>();
  for (const [taxon, rawArr] of taxonTotalsBySample.entries()) {
    const pctArr = new Array<number>(numSamples).fill(0);
    let sumPct = 0;
    let maxPct = 0;
    let presentCount = 0;

    for (let s = 0; s < numSamples; s++) {
      const denom = sampleTotals[s];
      const val = rawArr[s] || 0;
      const pct = denom > 0 ? (val / denom) * 100 : 0;
      pctArr[s] = pct;
      sumPct += pct;
      if (pct > maxPct) maxPct = pct;
      if (val > 0) presentCount += 1;
    }

    if (maxPct <= 0) continue;
    pctMatrix.set(taxon, pctArr);
    stats.push({
      taxon,
      meanPct: Number((sumPct / numSamples).toFixed(2)),
      maxPct: Number(maxPct.toFixed(2)),
      prevalencePct: Number(((presentCount / numSamples) * 100).toFixed(1)),
    });
  }

  if (stats.length === 0) return null;

  // Sort taxa by mean abundance descending, placing Unclassified after classified taxa of equal weight
  stats.sort((a, b) => {
    if (a.taxon === 'Unclassified' && b.taxon !== 'Unclassified' && stats.length > 1) {
      return b.meanPct - a.meanPct + 0.001;
    }
    return b.meanPct - a.meanPct;
  });

  const primaryTaxa = stats.slice(0, TOP_TAXA_COUNT).map((s) => s.taxon);
  const hasOther = stats.length > TOP_TAXA_COUNT;
  const topTaxa = hasOther ? [...primaryTaxa, 'Other'] : primaryTaxa;

  const samples = sampleNames.map((sample, sIdx) => {
    const values: Record<string, number> = {};
    let topSum = 0;
    for (const taxon of primaryTaxa) {
      const pct = pctMatrix.get(taxon)?.[sIdx] ?? 0;
      values[taxon] = Number(pct.toFixed(2));
      topSum += pct;
    }
    if (hasOther) {
      const otherVal = Math.max(0, 100 - topSum);
      values.Other = Number(otherVal.toFixed(2));
    }
    return { sample, values };
  });

  return {
    rank,
    topTaxa,
    samples,
    meanAbundance: stats.slice(0, 20),
  };
}

function computeDiversityFromFeatureVectors(
  sampleNames: string[],
  featureCountsBySample: number[][]
): MicrobiomeSampleDiversity[] {
  return sampleNames.map((sample, idx) => {
    const vec = featureCountsBySample[idx] || [];
    let total = 0;
    let observed = 0;
    for (let i = 0; i < vec.length; i++) {
      const v = vec[i];
      if (v > 0) {
        total += v;
        observed += 1;
      }
    }
    let shannon = 0;
    let simpsonSumSq = 0;
    if (total > 0) {
      for (let i = 0; i < vec.length; i++) {
        const v = vec[i];
        if (v > 0) {
          const p = v / total;
          shannon -= p * Math.log(p);
          simpsonSumSq += p * p;
        }
      }
    }
    return {
      sample,
      totalReads: Math.round(total),
      observedTaxa: observed,
      shannon: Number(shannon.toFixed(3)),
      simpson: Number((total > 0 ? 1 - simpsonSumSq : 0).toFixed(3)),
    };
  });
}

/**
 * Parses NASA OSDR GeneLab processed microbiome tables:
 * 1) GAmplicon 16S/ITS taxonomy-and-counts TSV (OTU_ID/ASV_ID + rank columns + sample read counts)
 * 2) GMetagenomics MetaPhlAn taxonomy TSV (clade_name + optional NCBI_tax_id + sample relative abundances)
 * 3) Generic taxonomy/lineage CSV or TSV tables
 */
export function parseProcessedMicrobiomeTable(
  rawText: string,
  accession: string,
  selectedFile: MicrobiomeFileInfo,
  availableFiles: MicrobiomeFileInfo[]
): MicrobiomeDatasetResponse {
  const allLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  // Skip comment lines (e.g. #mpa_v30_CHOCOPhlAn_201901)
  let headerIdx = 0;
  while (headerIdx < allLines.length && allLines[headerIdx].startsWith('#')) {
    // Allow QIIME #OTU ID header line
    if (/^#?otu[\s_]?id\b|^#?asv[\s_]?id\b/i.test(allLines[headerIdx])) break;
    headerIdx += 1;
  }

  if (headerIdx >= allLines.length) {
    throw new Error(`Processed microbiome file ${selectedFile.filename} appears empty.`);
  }

  const headerLine = allLines[headerIdx].replace(/^#/, '');
  const delim = detectDelimiter(headerLine);
  const headers = splitDelimitedLine(headerLine, delim).map((h) => h.trim());
  const lowerHeaders = headers.map((h) => h.toLowerCase());

  const isMetaphlan =
    lowerHeaders[0] === 'clade_name' ||
    lowerHeaders[0] === 'taxonomy' ||
    lowerHeaders.includes('clade_name');

  // --- PIPELINE B: MetaPhlAn Metagenomics Table ---
  if (isMetaphlan && lowerHeaders.includes('clade_name')) {
    const cladeCol = lowerHeaders.indexOf('clade_name');
    const ncbiCol = lowerHeaders.indexOf('ncbi_tax_id');
    const nonSampleCols = new Set<number>([cladeCol]);
    if (ncbiCol >= 0) nonSampleCols.add(ncbiCol);

    const sampleColIndices: number[] = [];
    const sampleNames: string[] = [];
    headers.forEach((h, idx) => {
      if (!nonSampleCols.has(idx) && h.length > 0) {
        sampleColIndices.push(idx);
        sampleNames.push(h);
      }
    });

    const totalSampleCount = sampleNames.length;
    const displayIndices = sampleColIndices.slice(0, MAX_DISPLAY_SAMPLES);
    const displaySamples = sampleNames.slice(0, MAX_DISPLAY_SAMPLES);

    const rankMaps = new Map<MicrobiomeTaxRank, Map<string, number[]>>();
    const rankTotals = new Map<MicrobiomeTaxRank, number[]>();
    for (const rank of RANK_ORDER) {
      rankMaps.set(rank, new Map());
      rankTotals.set(rank, new Array<number>(displaySamples.length).fill(0));
    }

    let featureCount = 0;
    let sawUnknown = false;

    for (let r = headerIdx + 1; r < allLines.length; r++) {
      const cols = splitDelimitedLine(allLines[r], delim);
      const clade = (cols[cladeCol] || '').trim();
      if (!clade) continue;

      if (/^(unknown|unclassified)$/i.test(clade)) {
        sawUnknown = true;
        continue;
      }

      const parts = clade.split('|');
      const leaf = parts[parts.length - 1] || '';
      const prefix = leaf.slice(0, 3).toLowerCase();
      const rank = META_PREFIX_TO_RANK[prefix];
      if (!rank) continue;

      const taxonName = cleanTaxonName(leaf);
      const rMap = rankMaps.get(rank)!;
      const rTot = rankTotals.get(rank)!;

      let rowHasPositive = false;
      const existing = rMap.get(taxonName) ?? new Array<number>(displaySamples.length).fill(0);
      for (let s = 0; s < displayIndices.length; s++) {
        const val = parseFloat(cols[displayIndices[s]] || '0');
        if (Number.isFinite(val) && val > 0) {
          existing[s] += val;
          rTot[s] += val;
          rowHasPositive = true;
        }
      }
      if (rowHasPositive) {
        rMap.set(taxonName, existing);
        featureCount += 1;
      }
    }

    const ranks: Partial<Record<MicrobiomeTaxRank, MicrobiomeRankSummary>> = {};
    const availableRanks: MicrobiomeTaxRank[] = [];
    for (const rank of RANK_ORDER) {
      const summary = buildRankSummary(rank, displaySamples, rankMaps.get(rank)!, rankTotals.get(rank)!);
      if (summary) {
        ranks[rank] = summary;
        availableRanks.push(rank);
      }
    }

    // Fallback if MetaPhlAn file was 100% UNCLASSIFIED (e.g., low-biomass swab)
    if (availableRanks.length === 0 && sawUnknown && displaySamples.length > 0) {
      const fallbackRank: MicrobiomeTaxRank = 'phylum';
      ranks[fallbackRank] = {
        rank: fallbackRank,
        topTaxa: ['Unclassified'],
        samples: displaySamples.map((sample) => ({ sample, values: { Unclassified: 100 } })),
        meanAbundance: [{ taxon: 'Unclassified', meanPct: 100, maxPct: 100, prevalencePct: 100 }],
      };
      availableRanks.push(fallbackRank);
    }

    // Compute alpha diversity from deepest available rank (species -> genus -> phylum)
    const diversityRank = availableRanks[availableRanks.length - 1];
    const diversityVectors: number[][] = displaySamples.map(() => []);
    if (diversityRank) {
      const dMap = rankMaps.get(diversityRank);
      if (dMap) {
        for (const arr of dMap.values()) {
          for (let s = 0; s < displaySamples.length; s++) {
            diversityVectors[s].push(arr[s] || 0);
          }
        }
      }
    }
    const diversity = computeDiversityFromFeatureVectors(displaySamples, diversityVectors);

    return {
      accession,
      availableFiles,
      selectedFile,
      pipeline: 'metagenomics',
      featureCount,
      sampleCount: totalSampleCount,
      displayedSampleCount: displaySamples.length,
      availableRanks,
      diversity,
      ranks,
      note: sawUnknown
        ? 'MetaPhlAn abundances are normalized across classified microbial taxa per sample.'
        : undefined,
    };
  }

  // --- PIPELINE A: Amplicon (16S / ITS) taxonomy-and-counts TSV ---
  const rankColIndex = new Map<MicrobiomeTaxRank, number>();
  const metadataCols = new Set<number>([0]); // column 0 is OTU_ID / ASV_ID / Feature_ID

  lowerHeaders.forEach((h, idx) => {
    if (
      h === 'otu_id' ||
      h === 'asv_id' ||
      h === 'feature_id' ||
      h === 'id' ||
      h === 'domain' ||
      h === 'kingdom' ||
      h === 'superkingdom' ||
      h === 'taxonomy' ||
      h === 'lineage' ||
      h === 'confidence'
    ) {
      metadataCols.add(idx);
    }
    for (const rank of RANK_ORDER) {
      if (h === rank) {
        rankColIndex.set(rank, idx);
        metadataCols.add(idx);
      }
    }
  });

  const singleTaxCol = lowerHeaders.findIndex((h) => h === 'taxonomy' || h === 'lineage');

  const sampleColIndices: number[] = [];
  const sampleNames: string[] = [];
  headers.forEach((h, idx) => {
    if (!metadataCols.has(idx) && h.length > 0) {
      sampleColIndices.push(idx);
      sampleNames.push(h);
    }
  });

  if (sampleColIndices.length === 0) {
    throw new Error(
      `Could not identify sample count columns in ${selectedFile.filename}. Expected GeneLab taxonomy-and-counts or MetaPhlAn format.`
    );
  }

  const totalSampleCount = sampleNames.length;
  const displayIndices = sampleColIndices.slice(0, MAX_DISPLAY_SAMPLES);
  const displaySamples = sampleNames.slice(0, MAX_DISPLAY_SAMPLES);
  const numDisp = displaySamples.length;

  const activeRanks: MicrobiomeTaxRank[] =
    rankColIndex.size > 0
      ? RANK_ORDER.filter((r) => rankColIndex.has(r))
      : singleTaxCol >= 0
      ? RANK_ORDER
      : ['genus'];

  const rankMaps = new Map<MicrobiomeTaxRank, Map<string, number[]>>();
  for (const r of activeRanks) {
    rankMaps.set(r, new Map());
  }

  const sampleTotals = new Array<number>(numDisp).fill(0);
  const featureVectors: number[][] = Array.from({ length: numDisp }, () => []);
  let featureCount = 0;

  for (let rowIdx = headerIdx + 1; rowIdx < allLines.length; rowIdx++) {
    const cols = splitDelimitedLine(allLines[rowIdx], delim);
    if (cols.length < 2) continue;

    let rowSum = 0;
    const rowCounts = new Array<number>(numDisp).fill(0);
    for (let s = 0; s < numDisp; s++) {
      const val = parseFloat(cols[displayIndices[s]] || '0');
      if (Number.isFinite(val) && val > 0) {
        rowCounts[s] = val;
        rowSum += val;
      }
    }
    if (rowSum <= 0) continue;

    featureCount += 1;
    for (let s = 0; s < numDisp; s++) {
      sampleTotals[s] += rowCounts[s];
      featureVectors[s].push(rowCounts[s]);
    }

    // Extract taxonomy labels per rank
    let parsedLineage: Partial<Record<MicrobiomeTaxRank, string>> | null = null;
    if (rankColIndex.size === 0 && singleTaxCol >= 0) {
      const lineageRaw = (cols[singleTaxCol] || '').split(/[;|]/).map((p) => p.trim());
      parsedLineage = {};
      lineageRaw.forEach((seg, idx) => {
        const pref = seg.slice(0, 3).toLowerCase();
        if (META_PREFIX_TO_RANK[pref]) {
          parsedLineage![META_PREFIX_TO_RANK[pref]] = cleanTaxonName(seg);
        } else if (idx > 0 && idx - 1 < RANK_ORDER.length) {
          parsedLineage![RANK_ORDER[idx - 1]] = cleanTaxonName(seg);
        }
      });
    }

    for (const rank of activeRanks) {
      let taxon = 'Unclassified';
      if (rankColIndex.has(rank)) {
        taxon = cleanTaxonName(cols[rankColIndex.get(rank)!]);
      } else if (parsedLineage && parsedLineage[rank]) {
        taxon = parsedLineage[rank]!;
      } else if (cols[0]) {
        taxon = cleanTaxonName(cols[0]);
      }

      const rMap = rankMaps.get(rank)!;
      let acc = rMap.get(taxon);
      if (!acc) {
        acc = new Array<number>(numDisp).fill(0);
        rMap.set(taxon, acc);
      }
      for (let s = 0; s < numDisp; s++) {
        acc[s] += rowCounts[s];
      }
    }
  }

  const ranks: Partial<Record<MicrobiomeTaxRank, MicrobiomeRankSummary>> = {};
  const availableRanks: MicrobiomeTaxRank[] = [];
  for (const rank of activeRanks) {
    const summary = buildRankSummary(rank, displaySamples, rankMaps.get(rank)!, sampleTotals);
    if (summary) {
      ranks[rank] = summary;
      availableRanks.push(rank);
    }
  }

  const diversity = computeDiversityFromFeatureVectors(displaySamples, featureVectors);

  return {
    accession,
    availableFiles,
    selectedFile,
    pipeline: selectedFile.pipeline,
    featureCount,
    sampleCount: totalSampleCount,
    displayedSampleCount: numDisp,
    availableRanks,
    diversity,
    ranks,
    note:
      totalSampleCount > MAX_DISPLAY_SAMPLES
        ? `Showing first ${MAX_DISPLAY_SAMPLES} of ${totalSampleCount} samples in this processed OSDR table.`
        : undefined,
  };
}
