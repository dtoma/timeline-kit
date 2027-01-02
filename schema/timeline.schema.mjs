/**
 * Single source of truth for TimelineKit's canonical JSON schema (v2.0),
 * powered by Zod. Used by both sheets-adapter.mjs and verify-site.mjs.
 */

import { z } from 'zod';

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DATE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const VALID_METRIC_FORMATS = ['count', 'number', 'compact', 'currency_eur', 'currency_usd', 'percent'];
export const VALID_METRIC_AGGREGATIONS = ['count', 'sum', 'max', 'latest'];
export const VALID_SOURCE_KINDS = ['official', 'press', 'technical', 'legal', 'academic', 'reference'];

export const ConfigSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().optional(),
  locale: z.string().default('en-US'),
  accentColor: z.string().regex(HEX_COLOR_RE).optional(),
  defaultSort: z.enum(['desc', 'asc']).default('desc'),
  siteUrl: z.string().optional(),
  authorName: z.string().optional(),
  authorUrl: z.string().optional(),
  aboutMd: z.string().optional(),
  methodologyMd: z.string().optional(),
  thesisMd: z.string().optional(),
  widgetDefaultLimit: z.number().int().min(1).max(50).default(5),
});

export const MetricSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string(),
  unit: z.string().optional(),
  format: z.enum(VALID_METRIC_FORMATS),
  aggregation: z.enum(VALID_METRIC_AGGREGATIONS),
  disclaimer: z.string().optional(),
  showInScoreboard: z.boolean(),
  showInCard: z.boolean(),
});

export const SourceSchema = z.object({
  title: z.string(),
  publisher: z.string().nullable(),
  publishedDate: z.string().nullable(),
  url: z.string(),
  archiveUrl: z.string().nullable(),
  kind: z.enum(VALID_SOURCE_KINDS).nullable(),
});

export const LedgerSchema = z.object({
  period: z.string(),
  scope: z.string().nullable(),
  unit: z.string(),
  moneyIn: z.number().nullable(),
  moneyOut: z.number().nullable(),
  balance: z.number().nullable(),
  gapPct: z.number().nullable(),
  status: z.enum(['surplus', 'deficit', 'balanced']).nullable(),
  note: z.string().nullable(),
});

export const EntrySchema = z.object({
  id: z.string().regex(SLUG_RE),
  status: z.enum(['published', 'draft', 'archived']),
  date: z.string().regex(DATE_RE),
  datePrecision: z.enum(['day', 'month', 'year']),
  disclosedDate: z.string().regex(DATE_RE).nullable(),
  title: z.string().min(1),
  entity: z.string().nullable(),
  summaryMd: z.string().min(1),
  highlight: z.boolean(),
  cardKind: z.enum(['event', 'ledger']).default('event'),
  image: z
    .object({
      url: z.string(),
      alt: z.string().optional(),
      credit: z.string().optional(),
    })
    .nullable(),
  ledger: LedgerSchema.nullable().optional(),
  metrics: z.record(z.string(), z.number().nullable()),
  sources: z.array(SourceSchema),
});

export const GlossarySchema = z.object({
  term: z.string(),
  aliases: z.array(z.string()),
  definitionMd: z.string(),
  url: z.string().nullable(),
});

export const TimelineSchema = z.strictObject({
  schemaVersion: z.literal('2.0'),
  generatedAt: z.string(),
  source: z
    .object({
      adapter: z.enum(['google-sheets', 'local-csv']),
      ref: z.string().optional(),
    })
    .optional(),
  config: ConfigSchema,
  metrics: z.array(MetricSchema),
  entries: z.array(EntrySchema),
  glossary: z.array(GlossarySchema),
  stats: z.object({
    totalEntries: z.number().int(),
    dateRange: z.object({
      earliest: z.string().nullable(),
      latest: z.string().nullable(),
    }),
    metrics: z.record(z.string(), z.number().nullable()),
  }),
});

/**
 * Validate a compiled timeline object against TimelineSchema plus cross-field invariants.
 * Returns an array of human-readable error strings (empty when valid).
 */
export function validateTimeline(timeline, { requirePublished = true } = {}) {
  const errors = [];
  const res = TimelineSchema.safeParse(timeline);
  if (!res.success) {
    for (const issue of res.error.issues) {
      const loc = issue.path.length > 0 ? issue.path.join('.') : 'root';
      errors.push(`schema (${loc}): ${issue.message}`);
    }
    return errors;
  }

  const seen = new Set();
  for (const e of res.data.entries) {
    if (seen.has(e.id)) errors.push(`schema: duplicate entry id "${e.id}"`);
    seen.add(e.id);
    if (requirePublished && e.status !== 'published') {
      errors.push(`privacy: non-published entry "${e.id}" (status="${e.status}") found in output`);
    }
  }
  if (res.data.stats.totalEntries !== res.data.entries.length) {
    errors.push('schema: stats.totalEntries does not match entries.length');
  }
  return errors;
}
