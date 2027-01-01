/**
 * Ghost Embeddable Widget HTML builder.
 * Uses real external assets (assets/widget.css, assets/shared-ui.js, assets/widget-app.js)
 * instead of burying CSS/JS inside template literals.
 */

import { escHtml, stripMarkdownPlain } from './format.mjs';
import { accentStyleTag, fontsHeadTags } from './render-card.mjs';

export function buildWidgetHtml(widget, timeline) {
  const locale = widget.locale || 'en-US';
  const cardMetrics = (timeline.metrics || []).filter((m) => m.showInCard);
  const newestUpTo15 = timeline.entries
    .slice()
    .sort((a, b) => -(a.date.localeCompare(b.date) || a.id.localeCompare(b.id)))
    .slice(0, 15)
    .map((e) => {
      const pm = cardMetrics.find((m) => typeof e.metrics[m.key] === 'number' && (e.metrics[m.key] > 0 || m.format === 'percent'));
      return {
        id: e.id,
        date: e.date,
        datePrecision: e.datePrecision,
        title: e.title,
        entity: e.entity,
        excerpt: stripMarkdownPlain(e.summaryMd, 165),
        highlight: e.highlight,
        sourceCount: e.sources.length,
        primaryMetric: pm ? { label: pm.label, value: e.metrics[pm.key], format: pm.format, unit: pm.unit } : undefined,
      };
    });

  const payload = {
    ...widget,
    defaultLimit: timeline.config.widgetDefaultLimit || 5,
    latestEntries: newestUpTo15,
  };
  const embeddedJson = JSON.stringify(payload).replace(/<\/script/gi, '<\\/script');

  return `<!DOCTYPE html>
<html lang="${escHtml(locale.slice(0, 2))}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(widget.title)} — Widget</title>
  ${fontsHeadTags()}
  <link rel="stylesheet" href="assets/widget.css" />
  ${accentStyleTag(widget.accentColor)}
</head>
<body>
  <div class="widget-box" id="widget-root"></div>
  <script id="widget-data" type="application/json">${embeddedJson}</script>
  <script src="assets/shared-ui.js" defer></script>
  <script src="assets/widget-app.js" defer></script>
</body>
</html>
`;
}
