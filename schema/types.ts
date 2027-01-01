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
  accentColor?: string;
  defaultSort: SortOrder;
  siteUrl?: string;
  authorName?: string;
  authorUrl?: string;
  aboutMd?: string;
  methodologyMd?: string;
  thesisMd?: string;
  widgetDefaultLimit: number;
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

export type CardKind = 'event' | 'ledger';

export interface EntryLedger {
  period: string;
  scope: string | null;
  unit: string;
  moneyIn: number | null;
  moneyOut: number | null;
  balance: number | null;
  gapPct: number | null;
  status: 'surplus' | 'deficit' | 'balanced' | null;
  note: string | null;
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
  highlight: boolean;
  cardKind?: CardKind;
  image: EntryImage | null;
  ledger?: EntryLedger | null;
  metrics: Record<string, number | null>;
  sources: EntrySource[];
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
  metrics: Record<string, number | null>;
}

export interface CanonicalTimeline {
  schemaVersion: '2.0';
  generatedAt: string;
  source: {
    adapter: 'google-sheets' | 'local-csv';
    ref?: string;
  };
  config: TimelineConfig;
  metrics: MetricDefinition[];
  entries: TimelineEntry[];
  glossary: GlossaryItem[];
  stats: TimelineStats;
}

export interface TimelineWidgetPayload {
  schemaVersion: '2.0';
  generatedAt: string;
  title: string;
  subtitle?: string;
  siteUrl?: string;
  locale: string;
  accentColor?: string;
  scoreboard: Array<{
    key: string;
    label: string;
    unit?: string;
    format: MetricFormat;
    value: number | null;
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
