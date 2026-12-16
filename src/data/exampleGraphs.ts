import { GraphEdgeData, GraphNodeData, SpokeGraphData } from '../types/graph';
import { STARTER_GRAPH } from './starterGraph';

export interface ExampleFinding {
  label: string;
  value: string;
  detail: string;
}

export interface CuratedExample {
  id: string;
  number: string;
  shortTitle: string;
  category: string;
  title: string;
  question: string;
  rationale: string;
  interpretation: string;
  figureCaption: string;
  workflowTip: string;
  findings: ExampleFinding[];
  highlightNodeIds?: string[];
  graph: SpokeGraphData;
}

const starterNodeMap = new Map<string, GraphNodeData>(
  STARTER_GRAPH.nodes.map((n) => [n.id, n])
);

function pickNodes(ids: string[], extras: GraphNodeData[] = []): GraphNodeData[] {
  const result: GraphNodeData[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const found = starterNodeMap.get(id);
    if (found && !seen.has(found.id)) {
      result.push(found);
      seen.add(found.id);
    }
  }
  for (const extra of extras) {
    if (!seen.has(extra.id)) {
      result.push(extra);
      seen.add(extra.id);
    }
  }
  return result;
}

function pickEdges(nodeIds: Set<string>, extras: GraphEdgeData[] = []): GraphEdgeData[] {
  const result: GraphEdgeData[] = [];
  const seen = new Set<string>();
  for (const edge of STARTER_GRAPH.edges) {
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target) && !seen.has(edge.id)) {
      result.push(edge);
      seen.add(edge.id);
    }
  }
  for (const extra of extras) {
    if (nodeIds.has(extra.source) && nodeIds.has(extra.target) && !seen.has(extra.id)) {
      result.push(extra);
      seen.add(extra.id);
    }
  }
  return result;
}

function makeSubgraph(
  name: string,
  source: string,
  nodeIds: string[],
  extraNodes: GraphNodeData[] = [],
  extraEdges: GraphEdgeData[] = [],
  edgeFilter?: (e: GraphEdgeData) => boolean
): SpokeGraphData {
  const nodes = pickNodes(nodeIds, extraNodes);
  const idSet = new Set(nodes.map((n) => n.id));
  const rawEdges = pickEdges(idSet, extraEdges);
  const edges = edgeFilter ? rawEdges.filter(edgeFilter) : rawEdges;
  return {
    name,
    source,
    generatedAt: '2026-03-01',
    nodes,
    edges,
  };
}

// --- Additional real NASA OSDR microbiome study nodes for Example 05 ---
const MICROBIOME_EXTRA_NODES: GraphNodeData[] = [
  {
    id: 'OSD-26',
    label: 'OSD-26',
    layer: 'Study',
    curie: 'OSDR:OSD-26',
    name: 'ISS Surface & Microbial Community 16S Amplicon Profiling',
    organism: 'Bacterial metagenome (16S rRNA)',
    taxon_id: 'NCBITaxon:408172',
    mission: 'ISS Microbial Tracking / Spaceflight',
    hardware: 'ISS Cabin Surface Swabs / 16S Amplicon',
    assay: 'Amplicon Sequencing (16S rRNA)',
    ontology: 'NASA OSDR / GeneLab',
    description:
      'GeneLab processed 16S rRNA bacterial amplicon taxonomy and count tables characterizing spaceflight microbial community composition and Shannon diversity.',
    external_url: 'https://osdr.nasa.gov/bio/repo/data/studies/OSD-26',
    metadata: {
      GLDS_Accession: 'GLDS-26',
      Pipeline: 'GAmplicon (16S taxonomy-and-counts)',
      Data_Type: 'Processed Microbiome',
    },
  },
  {
    id: 'OSD-65',
    label: 'OSD-65',
    layer: 'Study',
    curie: 'OSDR:OSD-65',
    name: 'Spaceflight Dual-Amplicon Bacterial (16S) & Fungal (ITS) Microbiome',
    organism: 'Bacterial & Fungal metagenome (16S / ITS)',
    taxon_id: 'NCBITaxon:408172',
    mission: 'ISS Environmental & Habitat Microbiome',
    hardware: 'ISS Habitat Swabs & Filters (16S + ITS)',
    assay: 'Amplicon Sequencing (16S rRNA & Fungal ITS)',
    ontology: 'NASA OSDR / GeneLab',
    description:
      'Dual-assay GeneLab amplicon dataset with 46 samples capturing both bacterial (16S) and fungal (ITS; Basidiomycota, Ascomycota) shifts across spaceflight sampling locations.',
    external_url: 'https://osdr.nasa.gov/bio/repo/data/studies/OSD-65',
    metadata: {
      GLDS_Accession: 'GLDS-65',
      Samples: '46 samples (16S & ITS)',
      Pipeline: 'GAmplicon (16S + ITS)',
    },
  },
  {
    id: 'OSD-249',
    label: 'OSD-249',
    layer: 'Study',
    curie: 'OSDR:OSD-249',
    name: 'Rodent Research Spaceflight Gut Microbiome (16S & MetaPhlAn Shotgun)',
    organism: 'Mouse gut metagenome (16S + Shotgun)',
    taxon_id: 'NCBITaxon:410661',
    mission: 'ISS Rodent Research Spaceflight',
    hardware: 'ISS Rodent Habitat (Fecal & Cecal Microbiome)',
    assay: '16S Amplicon + Whole-Genome Metagenomics (MetaPhlAn)',
    ontology: 'NASA OSDR / GeneLab',
    description:
      'Multi-pipeline OSDR microbiome investigation pairing 48-sample 16S amplicon taxonomy (Bacteroidota, Firmicutes, Deferribacterota) with 30-sample MetaPhlAn shotgun metagenomics.',
    external_url: 'https://osdr.nasa.gov/bio/repo/data/studies/OSD-249',
    metadata: {
      GLDS_Accession: 'GLDS-249',
      Samples: '48 amplicon / 30 MetaPhlAn',
      Pipeline: 'GAmplicon + GMetagenomics',
    },
  },
  {
    id: 'PECO:0007234',
    label: 'PECO:0007234 (microbial habitat)',
    layer: 'Factor',
    curie: 'PECO:0007234',
    name: 'biotic / microbial exposure',
    ontology: 'Plant Experimental Conditions Ontology (PECO)',
    description:
      'Exposure to closed-loop ISS microbial communities spanning bacterial (16S) and fungal (ITS) assemblages interacting with plants, habitats, and hosts.',
    external_url: 'https://ontobee.org/ontology/PECO?iri=http://purl.obolibrary.org/obo/PECO_0007234',
    metadata: {
      Category: 'Biotic / Microbiome Exposure',
      Assay_Modes: '16S Amplicon · Fungal ITS · MetaPhlAn',
    },
  },
];

const MICROBIOME_EXTRA_EDGES: GraphEdgeData[] = [
  {
    id: 'e-sef-26-sf',
    source: 'OSD-26',
    target: 'PECO:0007256',
    relation: 'EXPOSED_TO_SeF',
    hardware: 'ISS 16S Amplicon',
    notes: 'Spaceflight exposure profiled via GeneLab 16S bacterial taxonomy-and-counts pipeline.',
  },
  {
    id: 'e-sef-26-micro',
    source: 'OSD-26',
    target: 'PECO:0007234',
    relation: 'EXPOSED_TO_SeF',
    hardware: '16S rRNA Amplicon',
    notes: 'Processed bacterial community profile (mean Shannon H\' = 4.40 across samples).',
  },
  {
    id: 'e-sef-65-sf',
    source: 'OSD-65',
    target: 'PECO:0007256',
    relation: 'EXPOSED_TO_SeF',
    hardware: 'ISS 16S + ITS Swabs',
    notes: 'Dual bacterial 16S and fungal ITS habitat microbiome dataset (46 samples).',
  },
  {
    id: 'e-sef-65-micro',
    source: 'OSD-65',
    target: 'PECO:0007234',
    relation: 'EXPOSED_TO_SeF',
    hardware: '16S + ITS Amplicon',
    notes: 'Captures fungal Basidiomycota/Ascomycota and bacterial richness across ISS compartments.',
  },
  {
    id: 'e-sef-249-sf',
    source: 'OSD-249',
    target: 'PECO:0007256',
    relation: 'EXPOSED_TO_SeF',
    hardware: 'ISS Rodent Habitat',
    notes: 'Spaceflight gut microbiome cohort with paired 16S amplicon and MetaPhlAn shotgun assays.',
  },
  {
    id: 'e-sef-249-ug',
    source: 'OSD-249',
    target: 'PECO:0007144',
    relation: 'EXPOSED_TO_SeF',
    hardware: 'ISS Rodent Habitat',
    notes: 'Microgravity-associated shifts across Bacteroidota, Firmicutes, and Deferribacterota.',
  },
  {
    id: 'e-sef-249-micro',
    source: 'OSD-249',
    target: 'PECO:0007234',
    relation: 'EXPOSED_TO_SeF',
    hardware: 'GAmplicon + GMetagenomics',
    notes: 'Cross-pipeline microbiome validation (48 amplicon samples, 30 MetaPhlAn samples).',
  },
  {
    id: 'e-sef-313-micro',
    source: 'OSD-313',
    target: 'PECO:0007234',
    relation: 'EXPOSED_TO_SeF',
    hardware: 'Veggie Root Pillows',
    notes: 'Closed-loop ISS Veggie root zone co-exists with cabin microbial communities.',
  },
];

export const CURATED_EXAMPLES: CuratedExample[] = [
  {
    id: 'example-01-conserved-hardware',
    number: '01',
    shortTitle: 'Conserved vs. Hardware',
    category: 'Cross-Mission Transcriptomics',
    title: 'Conserved Spaceflight Responses Across Missions & Hardware',
    question:
      'Which genes exhibit consistent transcriptional shifts across independent NASA OSDR spaceflight hardware (BRIC-19 dark canisters vs. APEX-03-2 LED plates) versus chamber-specific artifacts?',
    rationale:
      'Spaceflight plant experiments differ sharply in lighting, ventilation, and growth substrate. By aligning OSD-120 (dark sealed BRIC-19 canisters) and OSD-37 (LED-lit APEX-03-2 square plates) through shared PECO environmental factors and TAIR10 gene hubs, researchers can isolate core microgravity-driven pathways from hardware-induced confounders.',
    interpretation:
      'Both OSD-120 and OSD-37 strongly induce oxidative-stress hub WRKY33 (+2.91 and +2.18 log2FC) and NAC001 (+1.84 and +1.38 log2FC) while consistently repressing cell-wall extensin ELP (−2.42 and −1.96 log2FC), confirming a hardware-independent microgravity core. Conversely, ethylene receptor ERS1 (+1.56) marks sealed dark BRIC canisters (PECO:0007147), whereas flavonoid enzyme TT4 (+2.65) reflects LED phototropic illumination (PECO:0007373).',
    figureCaption:
      'Figure 1. Cross-mission knowledge graph comparing NASA OSDR Arabidopsis datasets OSD-120 (BRIC-19) and OSD-37 (APEX-03-2) across shared spaceflight/microgravity factors (PECO:0007256, PECO:0007144) and hardware-specific regimes (PECO:0007147, PECO:0007373). Solid rose edges denote significant upregulation (log2FC > 0); blue edges denote downregulation (log2FC < 0).',
    workflowTip:
      'Open in Explorer and click OSD-120 or OSD-37 to compare exact fold changes side-by-side in the Cross-Study Expression Heatmap.',
    findings: [
      {
        label: 'Conserved ROS Hub',
        value: 'WRKY33 (+2.91 / +2.18)',
        detail: 'Upregulated in both dark BRIC-19 and LED APEX-03-2 roots (FDR ≤ 3.1e-7).',
      },
      {
        label: 'Conserved Cell-Wall Loss',
        value: 'ELP (−2.42 / −1.96)',
        detail: 'Reproducibly downregulated across independent flight hardware.',
      },
      {
        label: 'Hardware Divergences',
        value: 'ERS1 (+1.56) · TT4 (+2.65)',
        detail: 'Ethylene sensing tracks sealed BRIC; chalcone synthase tracks LED light.',
      },
    ],
    highlightNodeIds: ['AT2G38470', 'AT1G12090', 'AT1G01010'],
    graph: makeSubgraph(
      'Example 01: Conserved Spaceflight vs. Hardware Signatures',
      'Curated FAIR Subgraph · NASA OSDR (OSD-120, OSD-37) · PECO · TAIR10',
      [
        'PECO:0007256',
        'PECO:0007144',
        'PECO:0007147',
        'PECO:0007373',
        'OSD-120',
        'OSD-37',
        'AT2G38470',
        'AT1G12090',
        'AT1G01010',
        'AT4G25480',
        'AT2G40940',
        'AT5G13930',
      ]
    ),
  },
  {
    id: 'example-02-translational-crops',
    number: '02',
    shortTitle: 'Arabidopsis → Crops',
    category: 'Cross-Species Orthology',
    title: 'Translational Targets from Arabidopsis to Spaceflight Crops',
    question:
      'Which stress-responsive Arabidopsis (TAIR10) hubs map to high-identity Solanum lycopersicum (tomato) orthologs with concordant spaceflight regulation for bioregenerative life support?',
    rationale:
      'Most historical spaceflight transcriptomics data were collected in Arabidopsis thaliana, whereas long-duration lunar and Martian habitats require edible crops like dwarf tomato (Solanum lycopersicum cv. Micro-Tom, OSD-313). Bridging model studies to crop MGenes through Ensembl Plants / OrthoFinder orthology edges identifies high-confidence engineering and breeding targets.',
    interpretation:
      'Five TAIR10 hubs show directionally identical transcriptional regulation in spaceflight tomato orthologs. SlWRKY33A (68.5% identity) displays the strongest root induction (+3.04 log2FC, FDR 1.2e-10), directly mirroring Arabidopsis WRKY33. In illuminated leaves, flavonoid regulator SlCHS1 (86.4% identity, +2.27) and ABA phosphatase SlPP2C1 (71.9% identity, −1.61) closely track TT4 (+2.65) and AHG3 (−1.48).',
    figureCaption:
      'Figure 2. Cross-species translational orthology graph connecting Arabidopsis thaliana studies (OSD-120, OSD-37) and Solanum lycopersicum spaceflight study (OSD-313) across root (PO:0025025) and leaf (PO:0025034) tissues. Dotted purple edges encode reciprocal ortholog links (IS_ORTHOLOG_OF_MGtG) annotated with amino-acid sequence identity.',
    workflowTip:
      'Open in Explorer and click any purple MGene triangle (e.g., SlWRKY33A) to inspect its orthology pipeline, sequence identity, and paired TAIR10 expression profile.',
    findings: [
      {
        label: 'Top Root Target',
        value: 'SlWRKY33A (+3.04)',
        detail: '68.5% identity one-to-one ortholog of AT2G38470 (WRKY33).',
      },
      {
        label: 'Highest Sequence Identity',
        value: 'SlCHS1 (86.4% id)',
        detail: 'Concordant leaf induction (+2.27 vs. TT4 +2.65) under Veggie LEDs.',
      },
      {
        label: 'Conserved ABA Repression',
        value: 'SlPP2C1 (−1.61)',
        detail: '71.9% identity ortholog of AHG3 (−1.48), signaling stomatal tuning.',
      },
    ],
    highlightNodeIds: ['Solyc09g014990', 'AT2G38470', 'Solyc05g053550', 'AT5G13930'],
    graph: makeSubgraph(
      'Example 02: Arabidopsis-to-Tomato Translational Orthology',
      'Curated FAIR Subgraph · NASA OSDR (OSD-120, OSD-37, OSD-313) · TAIR10 · ITAG4.0',
      [
        'PO:0025025',
        'PO:0025034',
        'OSD-120',
        'OSD-37',
        'OSD-313',
        'AT2G38470',
        'AT1G01010',
        'AT5G13930',
        'AT3G11410',
        'AT3G23250',
        'Solyc09g014990',
        'Solyc01g009860',
        'Solyc05g053550',
        'Solyc06g076400',
        'Solyc04g078640',
      ]
    ),
  },
  {
    id: 'example-03-pathway-enrichment',
    number: '03',
    shortTitle: 'KEGG & GO Pathways',
    category: 'Functional Enrichment',
    title: 'Pathway- and Process-Level Mechanisms of Plant Adaptation',
    question:
      'Which KEGG metabolic pathways and Gene Ontology biological processes are coordinately enriched across co-regulated spaceflight gene clusters?',
    rationale:
      'Single-gene fold changes rarely reveal system-level adaptation on their own. Grouping differentially expressed TAIR10 hubs across OSD-120 and OSD-37 enables real-time KEGG pathway and g:Profiler GO (Biological Process, Molecular Function, Cellular Component) enrichment to pinpoint actionable regulatory networks.',
    interpretation:
      'The 8-gene Arabidopsis spaceflight regulon converges on four coherent biological axes: MAPK / oxidative stress transcription (WRKY33, DREB1A, RD29A), phytohormone signal transduction spanning ABA and ethylene (AHG3, ERS1), phenylpropanoid / flavonoid secondary metabolism (TT4, MYB15), and structural cell-wall mechanics (ELP).',
    figureCaption:
      'Figure 3. Co-regulated Arabidopsis spaceflight gene cluster derived from OSD-120 and OSD-37 under orbital spaceflight (PECO:0007256) and microgravity (PECO:0007144). All 8 TAIR10 loci serve as live query inputs for KEGG ath pathway enrichment and GO BP/MF/CC enrichment scoring.',
    workflowTip:
      'Open in Explorer to inspect live KEGG pathway and GO (-log10 FDR bar chart) enrichment tables in the Detail Inspector, or Shift-select any subset of genes.',
    findings: [
      {
        label: 'Stress & Hormonal Axis',
        value: '5 / 8 TFs & Sensors',
        detail: 'WRKY33, DREB1A, RD29A, AHG3, and ERS1 anchor abiotic/hormone signaling.',
      },
      {
        label: 'Secondary Metabolism',
        value: 'TT4 (+2.65) · MYB15 (+1.92)',
        detail: 'Phenylpropanoid flavonoid & lignification pathways co-activate in flight.',
      },
      {
        label: 'Live Enrichment Ready',
        value: 'KEGG ath + GO BP/MF/CC',
        detail: 'Direct TAIR10 AGI mapping enables zero-conversion enrichment queries.',
      },
    ],
    highlightNodeIds: ['AT2G38470', 'AT4G25480', 'AT5G52310', 'AT5G13930'],
    graph: makeSubgraph(
      'Example 03: Co-Regulated Spaceflight Pathway Cluster',
      'Curated FAIR Subgraph · NASA OSDR (OSD-120, OSD-37) · KEGG · Gene Ontology',
      [
        'PECO:0007256',
        'PECO:0007144',
        'OSD-120',
        'OSD-37',
        'AT2G38470',
        'AT5G52310',
        'AT4G25480',
        'AT3G11410',
        'AT5G13930',
        'AT1G12090',
        'AT3G23250',
        'AT2G40940',
      ]
    ),
  },
  {
    id: 'example-04-tissue-divergence',
    number: '04',
    shortTitle: 'Root vs. Shoot Organs',
    category: 'Plant Ontology Anatomy',
    title: 'Tissue-Specific Vulnerability and Root-vs-Shoot Divergence',
    question:
      'How do root, hypocotyl, leaf, and shoot transcriptomes diverge under microgravity, and which transcriptional programs are strictly organ-specific?',
    rationale:
      'Whole-seedling RNA-Seq often masks opposing transcriptional shifts between gravity-sensing roots and photosynthetic leaves. Explicit Plant Ontology (PO) anatomy links partition spaceflight responses across PO:0025025 (root), PO:0020100 (hypocotyl), PO:0025034 (leaf), and PO:0009006 (shoot system).',
    interpretation:
      'Roots undergo intense oxidative signaling (WRKY33 +2.91/+2.18), secondary lignification (MYB15 +1.92), and extensin wall loosening (ELP −2.42/−1.96). Hypocotyls prioritize desiccation and ethylene-linked elongation (RD29A +2.34, ERS1 +1.56). Aerial leaves re-tune photoprotection and ABA stomatal control (TT4 +2.65, AHG3 −1.48), while shoots suppress phloem nitrate remobilization (NRT1.7 −1.74).',
    figureCaption:
      'Figure 4. Organ-resolved Plant Ontology (PO) knowledge graph partitioning differential gene expression across four anatomical structures (root, hypocotyl, leaf, and shoot system) assayed in OSD-120 and OSD-37. Hexagon nodes denote standardized PO terms linked via PERFORMED_ON_SpA.',
    workflowTip:
      'Open in Explorer and click any green Anatomy hexagon (e.g., PO:0025025 root or PO:0025034 leaf), then choose Focus Neighborhood to isolate organ-specific genes.',
    findings: [
      {
        label: 'Root Remodeling',
        value: 'WRKY33 · MYB15 · ELP',
        detail: 'ROS induction paired with structural extensin repression in PO:0025025.',
      },
      {
        label: 'Leaf Photoprotection',
        value: 'TT4 (+2.65) · AHG3 (−1.48)',
        detail: 'Flavonoid upregulation and ABA de-repression in PO:0025034 leaves.',
      },
      {
        label: 'Shoot Nutrient Flux',
        value: 'NRT1.7 (−1.74)',
        detail: 'Phloem nitrate transporter reduced under altered microgravity transpiration.',
      },
    ],
    highlightNodeIds: ['PO:0025025', 'PO:0025034', 'PO:0020100', 'PO:0009006'],
    graph: makeSubgraph(
      'Example 04: Organ-Resolved Root vs. Shoot Divergence',
      'Curated FAIR Subgraph · NASA OSDR (OSD-120, OSD-37) · Plant Ontology (PO)',
      [
        'PO:0025025',
        'PO:0020100',
        'PO:0025034',
        'PO:0009006',
        'OSD-120',
        'OSD-37',
        'AT2G38470',
        'AT1G12090',
        'AT3G23250',
        'AT5G52310',
        'AT2G40940',
        'AT5G13930',
        'AT3G11410',
        'AT1G69870',
      ]
    ),
  },
  {
    id: 'example-05-microbiome-shifts',
    number: '05',
    shortTitle: 'Spaceflight Microbiomes',
    category: 'Amplicon & Metagenomics',
    title: 'Spaceflight Microbiome Shifts, Diversity & Plant-Habitat Context',
    question:
      'How do microbial community composition and alpha diversity shift across NASA OSDR 16S/ITS amplicon and MetaPhlAn shotgun studies alongside closed-loop plant habitats?',
    rationale:
      'Plants and astronauts share enclosed spacecraft microbiomes. Integrating real NASA OSDR processed microbiome studies—OSD-26 (16S bacterial), OSD-65 (dual 16S bacterial + ITS fungal), and OSD-249 (16S amplicon + MetaPhlAn shotgun)—with ISS Veggie crop study OSD-313 connects community ecology with host oxidative-stress pathways.',
    interpretation:
      'Live NASA OSDR processed tables reveal high baseline bacterial diversity in OSD-26 (mean Shannon H\' = 4.40), dual fungal-bacterial community profiling across 46 samples in OSD-65 (Basidiomycota and Ascomycota in ITS), and multi-pipeline concordance across 48 amplicon / 30 MetaPhlAn samples in OSD-249 (Bacteroidota, Firmicutes, Deferribacterota). Linking these cohorts to OSD-313 root pillows highlights candidate plant biotic-stress sentinels (WRKY33, SlWRKY33A, MYB15).',
    figureCaption:
      'Figure 5. Integrated spaceflight microbiome and plant-habitat graph linking live NASA OSDR amplicon/metagenomics datasets (OSD-26, OSD-65, OSD-249) and ISS Veggie crop study OSD-313 via shared spaceflight (PECO:0007256), microgravity (PECO:0007144), and biotic/microbial habitat (PECO:0007234) factors.',
    workflowTip:
      'Open in Explorer and click OSD-26, OSD-65, or OSD-249 to automatically fetch and plot live NASA OSDR stacked taxonomic abundance and alpha diversity charts.',
    findings: [
      {
        label: 'OSD-26 (16S Amplicon)',
        value: "Shannon H' = 4.40",
        detail: 'GeneLab GAmplicon bacterial 16S taxonomy-and-counts table.',
      },
      {
        label: 'OSD-65 (16S + ITS)',
        value: '46 Samples · 2 Assays',
        detail: 'Simultaneous bacterial (16S) and fungal (ITS) habitat profiling.',
      },
      {
        label: 'OSD-249 (Multi-Pipeline)',
        value: '48 16S · 30 MetaPhlAn',
        detail: 'Switch directly between amplicon and shotgun taxonomy in Inspector.',
      },
    ],
    highlightNodeIds: ['OSD-26', 'OSD-65', 'OSD-249', 'PECO:0007234'],
    graph: makeSubgraph(
      'Example 05: Spaceflight Microbiome & Plant-Habitat Synthesis',
      'Curated FAIR Subgraph · NASA OSDR (OSD-26, OSD-65, OSD-249, OSD-313) · GAmplicon · MetaPhlAn',
      [
        'PO:0025025',
        'PECO:0007256',
        'PECO:0007144',
        'OSD-313',
        'AT2G38470',
        'AT3G23250',
        'Solyc09g014990',
        'Solyc04g078640',
      ],
      MICROBIOME_EXTRA_NODES,
      MICROBIOME_EXTRA_EDGES
    ),
  },
  {
    id: 'example-06-fair-multihop',
    number: '06',
    shortTitle: 'Multi-Hop FAIR Synthesis',
    category: 'End-to-End Provenance',
    title: 'Multi-Hop Hypothesis Generation & Reproducible FAIR Reporting',
    question:
      'How do 5-layer multi-hop paths (Factor → Study → Anatomy → TAIR10 Gene → Crop Ortholog) unify multi-omics evidence into auditable, publication-ready FAIR artifacts?',
    rationale:
      'Modern NASA GeneLab Analysis Working Group (AWG) publications require end-to-end provenance: every gene claim must trace back to an OSDR accession, standardized OBO ontology CURIEs (PO, PECO), statistical thresholds (log2FC, FDR), and cross-species orthology scores.',
    interpretation:
      'This complete 5-layer reference architecture unifies three spaceflight RNA-Seq studies (OSD-120, OSD-37, OSD-313), four Plant Ontology tissues, four PECO experimental factors, ten TAIR10 gene hubs, and seven Solanum lycopersicum orthologs into 43 directed semantic edges. Every node and edge exports cleanly as vector SVG, high-DPI PNG, structured FAIR JSON, or Markdown enrichment tables.',
    figureCaption:
      'Figure 6. Complete 5-layer SPOKE-Plant-GeneLab FAIR reference graph spanning experimental factors (PECO), plant anatomies (PO), NASA OSDR studies (OSD-120, OSD-37, OSD-313), Arabidopsis TAIR10 hubs, and Solanum lycopersicum crop orthologs (28 nodes, 43 directed edges).',
    workflowTip:
      'Open in Explorer to query multi-hop paths with the AI Assistant, then use Export → Summary Report (Markdown or JSON) to archive complete statistics.',
    findings: [
      {
        label: 'Schema Coverage',
        value: '5 Layers · 28 Nodes',
        detail: 'PECO Factors, PO Anatomies, OSDR Studies, TAIR10 Genes, Crop MGenes.',
      },
      {
        label: 'Directed Provenance',
        value: '43 Semantic Edges',
        detail: '20 DE measurements, 7 ortholog links, 7 anatomy & 9 factor relations.',
      },
      {
        label: 'FAIR Export Formats',
        value: 'SVG · 3× PNG · JSON · MD',
        detail: 'Publication vector graphics paired with machine-readable graph schemas.',
      },
    ],
    highlightNodeIds: ['OSD-120', 'OSD-37', 'OSD-313'],
    graph: STARTER_GRAPH,
  },
];
