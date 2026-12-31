export type ThemePreset = 'investigative-newspaper' | 'editorial-zine' | 'minimal';
export type SortOrder = 'desc' | 'asc';
export type EntryStatus = 'published' | 'draft' | 'archived';
export type DatePrecision = 'day' | 'month' | 'year';
export type MetricFormat = 'count' | 'number' | 'compact' | 'currency_eur' | 'currency_usd' | 'percent';
export type MetricAggregation = 'count' | 'sum' | 'max' | 'latest';
export type SourceKind = 'official' | 'press' | 'technical' | 'legal';

export interface TimelineConfig {
  title: string;
  subtitle?: string;
  locale: string;
  theme: ThemePreset;
  accentColor?: string;
  defaultSort: SortOrder;
  siteUrl?: string;
  authorName?: string;
  authorUrl?: string;
  aboutMd?: string;
  methodologyMd?: string;
  widgetDefaultLimit: number;
  embedAllowedOrigins: string;
}

export interface FacetDefinition {
  key: string;
  label: string;
  multi: boolean;
  allowedValues: string[];
  disclaimer?: string;
  showInCard: boolean;
}

export interface MetricDefinition {
  key: string;
  label: string;
  unit?: string;
  format: MetricFormat;
  aggregation: MetricAggregation;
  disclaimer?: string;
  showInScoreboard: boolean;
  showInCard: boolean;
}

export interface EntrySource {
  title: string;
  publisher: string | null;
  publishedDate: string | null;
  url: string;
  archiveUrl: string | null;
  kind: SourceKind | null;
}

export interface EntryImage {
  url: string;
  alt?: string;
  credit?: string;
}

export interface TimelineEntry {
  id: string;
  status: EntryStatus;
  date: string;
  datePrecision: DatePrecision;
  disclosedDate: string | null;
  title: string;
  entity: string | null;
  summaryMd: string;
  threadId: string | null;
  threadLabel: string | null;
  highlight: boolean;
  image: EntryImage | null;
  facets: Record<string, string[]>;
  metrics: Record<string, number | null>;
  sources: EntrySource[];
}

export interface StoryThread {
  id: string;
  label: string;
  entryIds: string[];
}

export interface GlossaryItem {
  term: string;
  aliases: string[];
  definitionMd: string;
  url: string | null;
}

export interface TimelineStats {
  totalEntries: number;
  dateRange: {
    earliest: string | null;
    latest: string | null;
  };
  metrics: Record<string, number>;
  facetCounts: Record<string, Record<string, number>>;
  entityCounts: Record<string, number>;
}

export interface CanonicalTimeline {
  schemaVersion: '1.0';
  generatedAt: string;
  source: {
    adapter: 'google-sheets' | 'local-csv' | 'markdown';
    ref?: string;
  };
  config: TimelineConfig;
  fields: {
    facets: FacetDefinition[];
    metrics: MetricDefinition[];
  };
  entries: TimelineEntry[];
  threads: StoryThread[];
  glossary: GlossaryItem[];
  stats: TimelineStats;
}

/** Compact payload tailored for the embeddable Ghost widget (small & instant to load). */
export interface TimelineWidgetPayload {
  schemaVersion: '1.0';
  generatedAt: string;
  title: string;
  subtitle?: string;
  siteUrl?: string;
  locale: string;
  theme: ThemePreset;
  accentColor?: string;
  scoreboard: Array<{
    key: string;
    label: string;
    unit?: string;
    format: MetricFormat;
    value: number;
    disclaimer?: string;
  }>;
  latestEntries: Array<{
    id: string;
    date: string;
    datePrecision: DatePrecision;
    title: string;
    entity: string | null;
    excerpt: string;
    highlight: boolean;
    sourceCount: number;
    primaryMetric?: { label: string; value: number; format: MetricFormat; unit?: string };
  }>;
}
