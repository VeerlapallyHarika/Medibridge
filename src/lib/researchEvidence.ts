import type { ApiError } from '@/types/common';

export interface ParsedResearchCitation {
  key: string;
  evidenceId?: string;
  sourceType: string;
  sourceLabel: string;
  isUnverifiedWeb: boolean;
  title: string;
  authors?: string;
  journal?: string;
  year?: string;
  publicationDate?: string;
  pmid?: string;
  pmidUrl?: string;
  doi?: string;
  doiUrl?: string;
  url?: string;
  documentName?: string;
  pageNumber?: number;
  /** Strictly true/false only when explicitly reported by the backend; otherwise null. */
  peerReviewed: boolean | null;
  /** Strictly true only when explicitly reported true by the backend. */
  clinicallyValidated: boolean;
}

export interface ParsedResearchSourceStatus {
  source: string;
  sourceLabel: string;
  status: string;
  retrievedCount?: number;
  addedCount?: number;
  errorCode?: string;
}

export interface ParsedKnowledgeSourceLink {
  name: string;
  url: string;
  publisher?: string;
  isUnverifiedWeb: boolean;
}

export interface ParsedResearchMetadata {
  researchAiUsed: boolean;
  researchAiStatus?: string;
  researchAiAnswer?: string;
  citations: ParsedResearchCitation[];
  retrievalStatus?: string;
  externalEvidenceStatus?: string;
  sourceStatuses: ParsedResearchSourceStatus[];
  iterationsCompleted?: number;
  duplicateCount?: number;
  stoppingReason?: string;
  researchDisclaimer?: string;
  hasRetrievalDetails: boolean;
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asFiniteNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

function asStrictBooleanOrNull(value: unknown): boolean | null {
  if (value === true) return true;
  if (value === false) return false;
  return null;
}

/**
 * Allows only valid https:// external URLs without embedded credentials.
 * Blocks javascript:, data:, vbscript:, http:, and malformed URLs.
 */
export function sanitizeExternalUrl(raw: unknown): string | undefined {
  const candidate = asNonEmptyString(raw);
  if (!candidate) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function sanitizePmid(raw: unknown): string | undefined {
  const candidate = asNonEmptyString(raw);
  if (!candidate) return undefined;
  const cleaned = candidate.replace(/^pmid\s*:?\s*/i, '').trim();
  return /^\d{1,12}$/.test(cleaned) ? cleaned : undefined;
}

export function buildPmidUrl(pmid: string): string {
  return `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`;
}

export function sanitizeDoi(raw: unknown): string | undefined {
  const candidate = asNonEmptyString(raw);
  if (!candidate) return undefined;
  const cleaned = candidate
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi\s*:?\s*/i, '')
    .trim();
  return /^10\.\d{4,9}\/[^\s<>"']+$/i.test(cleaned) ? cleaned : undefined;
}

export function buildDoiUrl(doi: string): string {
  const encoded = doi
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `https://doi.org/${encoded}`;
}

export function normalizeUrlForDedup(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    const normalized = parsed.toString().toLowerCase();
    return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, '');
  }
}

export function extractAuthorsText(raw: unknown): string | undefined {
  if (Array.isArray(raw)) {
    const names = raw
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
    if (names.length === 0) return undefined;
    if (names.length <= 3) return names.join(', ');
    return `${names.slice(0, 3).join(', ')} et al.`;
  }
  return asNonEmptyString(raw);
}

export function extractYearText(publicationDate?: string): string | undefined {
  if (!publicationDate) return undefined;
  const match = publicationDate.match(/\b(19|20)\d{2}\b/);
  return match ? match[0] : publicationDate;
}

export function classifySourceProvenance(
  sourceType?: string | null,
  sourceName?: string | null,
): { sourceType: string; sourceLabel: string; isUnverifiedWeb: boolean } {
  const normalized = (sourceType ?? '').trim().toLowerCase();
  if (normalized === 'pubmed') {
    return { sourceType: 'pubmed', sourceLabel: 'PubMed / NCBI', isUnverifiedWeb: false };
  }
  if (normalized === 'qdrant') {
    return { sourceType: 'qdrant', sourceLabel: 'MediBridge Local Corpus', isUnverifiedWeb: false };
  }
  if (normalized === 'web_search' || normalized === 'serper' || normalized === 'web') {
    return {
      sourceType: 'web_search',
      sourceLabel: 'Web Search (Unverified)',
      isUnverifiedWeb: true,
    };
  }
  const fallbackName = asNonEmptyString(sourceName) ?? 'External Source';
  return {
    sourceType: normalized || 'unknown',
    sourceLabel: fallbackName,
    isUnverifiedWeb: false,
  };
}

function buildEvidenceAuthorLookup(rawEvidence: unknown): Map<string, string> {
  const lookup = new Map<string, string>();
  if (!Array.isArray(rawEvidence)) return lookup;
  for (const item of rawEvidence) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const authors = extractAuthorsText(rec.authors);
    if (!authors) continue;
    const evidenceId = asNonEmptyString(rec.evidenceId ?? rec.evidence_id);
    const pmid = sanitizePmid(rec.pmid);
    const doi = sanitizeDoi(rec.doi);
    if (evidenceId) lookup.set(`id:${evidenceId}`, authors);
    if (pmid) lookup.set(`pmid:${pmid}`, authors);
    if (doi) lookup.set(`doi:${doi.toLowerCase()}`, authors);
  }
  return lookup;
}

export function parseResearchCitations(
  rawCitations: unknown,
  rawEvidence?: unknown,
): ParsedResearchCitation[] {
  if (!Array.isArray(rawCitations)) return [];

  const authorLookup = buildEvidenceAuthorLookup(rawEvidence);
  const seenIds = new Set<string>();
  const seenPmids = new Set<string>();
  const seenDois = new Set<string>();
  const seenUrls = new Set<string>();
  const results: ParsedResearchCitation[] = [];

  for (let i = 0; i < rawCitations.length; i += 1) {
    const raw = rawCitations[i];
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;

    const evidenceId = asNonEmptyString(rec.evidenceId ?? rec.evidence_id);
    const pmid = sanitizePmid(rec.pmid);
    const doi = sanitizeDoi(rec.doi);
    const url = sanitizeExternalUrl(rec.url);
    const provenance = classifySourceProvenance(
      asNonEmptyString(rec.sourceType ?? rec.source_type),
      asNonEmptyString(rec.sourceName ?? rec.source_name),
    );
    const documentName = asNonEmptyString(rec.documentName ?? rec.document_name);
    const title =
      asNonEmptyString(rec.title) ??
      documentName ??
      asNonEmptyString(rec.sourceName ?? rec.source_name) ??
      (pmid ? `PubMed Record ${pmid}` : doi ? `DOI ${doi}` : undefined);

    if (!title && !url && !pmid && !doi && !documentName) {
      continue;
    }

    const doiKey = doi?.toLowerCase();
    const urlKey = url ? normalizeUrlForDedup(url) : undefined;
    if (
      (evidenceId && seenIds.has(evidenceId)) ||
      (pmid && seenPmids.has(pmid)) ||
      (doiKey && seenDois.has(doiKey)) ||
      (urlKey && seenUrls.has(urlKey))
    ) {
      continue;
    }

    if (evidenceId) seenIds.add(evidenceId);
    if (pmid) seenPmids.add(pmid);
    if (doiKey) seenDois.add(doiKey);
    if (urlKey) seenUrls.add(urlKey);

    const directAuthors = extractAuthorsText(rec.authors);
    const authors =
      directAuthors ??
      (evidenceId ? authorLookup.get(`id:${evidenceId}`) : undefined) ??
      (pmid ? authorLookup.get(`pmid:${pmid}`) : undefined) ??
      (doiKey ? authorLookup.get(`doi:${doiKey}`) : undefined);

    const publicationDate = asNonEmptyString(rec.publicationDate ?? rec.publication_date);
    const pageRaw = rec.pageNumber ?? rec.page_number;
    const pageNumber =
      typeof pageRaw === 'number' && Number.isFinite(pageRaw) && pageRaw > 0
        ? Math.floor(pageRaw)
        : undefined;

    // Preserve peer-review status strictly; never coerce null/undefined to true.
    const peerReviewed = asStrictBooleanOrNull(rec.peerReviewed ?? rec.peer_reviewed);
    // Web search results are never marked clinically validated in the UI unless explicitly true.
    const clinicallyValidated =
      provenance.isUnverifiedWeb
        ? false
        : rec.clinicallyValidated === true || rec.clinically_validated === true;

    results.push({
      key: evidenceId ?? pmid ?? doiKey ?? urlKey ?? `citation-${i}`,
      evidenceId,
      sourceType: provenance.sourceType,
      sourceLabel: provenance.sourceLabel,
      isUnverifiedWeb: provenance.isUnverifiedWeb,
      title: title ?? 'Untitled evidence source',
      authors,
      journal: asNonEmptyString(rec.journal),
      year: extractYearText(publicationDate),
      publicationDate,
      pmid,
      pmidUrl: pmid ? buildPmidUrl(pmid) : undefined,
      doi,
      doiUrl: doi ? buildDoiUrl(doi) : undefined,
      url,
      documentName,
      pageNumber,
      peerReviewed,
      clinicallyValidated,
    });
  }

  return results;
}

export function parseDeduplicatedKnowledgeSources(
  rawSources: unknown,
  citations: ParsedResearchCitation[] = [],
): ParsedKnowledgeSourceLink[] {
  if (!Array.isArray(rawSources)) return [];

  const seenUrls = new Set<string>();
  for (const c of citations) {
    if (c.url) seenUrls.add(normalizeUrlForDedup(c.url));
    if (c.pmidUrl) seenUrls.add(normalizeUrlForDedup(c.pmidUrl));
    if (c.doiUrl) seenUrls.add(normalizeUrlForDedup(c.doiUrl));
  }

  const out: ParsedKnowledgeSourceLink[] = [];
  for (const item of rawSources) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = asNonEmptyString(rec.name);
    const url = sanitizeExternalUrl(rec.url);
    if (!name || !url) continue;
    const normalized = normalizeUrlForDedup(url);
    if (seenUrls.has(normalized)) continue;
    seenUrls.add(normalized);

    const publisher = asNonEmptyString(rec.publisher);
    const isUnverifiedWeb =
      typeof publisher === 'string' && /web search.*unverified/i.test(publisher);

    out.push({ name, url, publisher, isUnverifiedWeb });
  }
  return out;
}

export function parseResearchSourceStatuses(raw: unknown): ParsedResearchSourceStatus[] {
  if (!Array.isArray(raw)) return [];
  const out: ParsedResearchSourceStatus[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const source = asNonEmptyString(rec.source);
    const status = asNonEmptyString(rec.status);
    if (!source || !status) continue;
    const provenance = classifySourceProvenance(source, source);
    out.push({
      source,
      sourceLabel: provenance.sourceLabel,
      status,
      retrievedCount: asFiniteNonNegativeInt(rec.retrievedCount ?? rec.retrieved_count),
      addedCount: asFiniteNonNegativeInt(rec.addedCount ?? rec.added_count),
      // Deliberately omit raw errorMessage so internal backend details are never rendered.
      errorCode: asNonEmptyString(rec.errorCode ?? rec.error_code),
    });
  }
  return out;
}

export function parseResearchMetadata(
  structuredOutput?: Record<string, unknown> | null,
): ParsedResearchMetadata {
  const output = structuredOutput && typeof structuredOutput === 'object' ? structuredOutput : {};
  const researchAiUsed = output.researchAiUsed === true;
  const researchAiStatus = asNonEmptyString(output.researchAiStatus);
  const researchAiAnswer = asNonEmptyString(output.researchAiAnswer);
  const citations = parseResearchCitations(output.citations, output.evidence);
  const retrievalStatus = asNonEmptyString(output.retrievalStatus);
  const externalEvidenceStatus = asNonEmptyString(output.externalEvidenceStatus);
  const sourceStatuses = parseResearchSourceStatuses(output.sourceStatuses);
  const iterationsCompleted = asFiniteNonNegativeInt(output.iterationsCompleted);
  const duplicateCount = asFiniteNonNegativeInt(output.duplicateCount);
  const stoppingReason = asNonEmptyString(output.stoppingReason);
  const researchDisclaimer = asNonEmptyString(output.researchDisclaimer);

  const hasRetrievalDetails = Boolean(
    retrievalStatus ||
      externalEvidenceStatus ||
      sourceStatuses.length > 0 ||
      iterationsCompleted !== undefined ||
      duplicateCount !== undefined ||
      stoppingReason,
  );

  return {
    researchAiUsed,
    researchAiStatus,
    researchAiAnswer,
    citations,
    retrievalStatus,
    externalEvidenceStatus,
    sourceStatuses,
    iterationsCompleted,
    duplicateCount,
    stoppingReason,
    researchDisclaimer,
    hasRetrievalDetails,
  };
}

export function formatResearchToken(value?: string): string {
  if (!value) return 'Unknown';
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatSafeAssistantError(apiErr: ApiError): {
  message: string;
  canRetry: boolean;
} {
  if (apiErr.code === 'TIMEOUT' || apiErr.status === 504) {
    return {
      message:
        'The request timed out before the Health Assistant finished. Research queries can take up to 3 minutes — you can try again when ready.',
      canRetry: true,
    };
  }
  if (apiErr.code === 'NETWORK_ERROR' || apiErr.status === 0) {
    return {
      message:
        'Unable to reach the MediBridge Health Assistant right now. Check your connection and try again.',
      canRetry: true,
    };
  }
  if (apiErr.isServiceUnavailable || apiErr.status === 502 || apiErr.status === 503) {
    return {
      message:
        'The MediBridge Health Assistant is temporarily unavailable. Please try again shortly.',
      canRetry: true,
    };
  }
  if (apiErr.code === 'SERVER_ERROR' || apiErr.status >= 500) {
    return {
      message:
        'The server could not complete this request right now. No internal details were exposed — please try again.',
      canRetry: true,
    };
  }
  if (apiErr.status === 401 || apiErr.code === 'UNAUTHORIZED') {
    return {
      message: 'Your session has expired. Please sign in again to continue.',
      canRetry: false,
    };
  }
  return {
    message: apiErr.message || 'Could not process your request. Please try again.',
    canRetry: apiErr.status !== 400 && apiErr.status !== 403,
  };
}
