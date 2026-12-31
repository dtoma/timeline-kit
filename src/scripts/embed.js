/**
 * TimelineKit Ghost Embed Script (~1.5 KB, zero dependencies)
 *
 * Paste into a Ghost HTML card:
 *   <div data-timeline-widget data-limit="5"></div>
 *   <script async src="https://fuites.example.fr/embed.js"></script>
 */
(function () {
  const scriptEl = document.currentScript;
  const baseUrl = scriptEl && scriptEl.src ? new URL('.', scriptEl.src).href : window.location.origin + '/';

  const containers = document.querySelectorAll('[data-timeline-widget]:not([data-timeline-mounted])');
  if (containers.length === 0) return;

  const iframesById = new Map();

  containers.forEach((el, idx) => {
    el.setAttribute('data-timeline-mounted', 'true');
    const widgetId = 'tkw-' + Date.now().toString(36) + '-' + idx;
    const limit = el.getAttribute('data-limit') || '';
    const theme = el.getAttribute('data-theme') || '';
    const compact = el.getAttribute('data-compact') || '';

    const params = new URLSearchParams();
    params.set('wid', widgetId);
    if (limit) params.set('limit', limit);
    if (theme) params.set('theme', theme);
    if (compact) params.set('compact', compact);

    const iframe = document.createElement('iframe');
    iframe.src = `${baseUrl}widget.html?${params.toString()}`;
    iframe.title = el.getAttribute('data-title') || 'Chronologie embarquée';
    iframe.loading = 'lazy';
    iframe.style.width = '100%';
    iframe.style.border = '0';
    iframe.style.display = 'block';
    iframe.style.overflow = 'hidden';
    iframe.style.minHeight = '320px';
    iframe.style.colorScheme = 'normal';
    iframe.setAttribute('scrolling', 'no');

    el.innerHTML = '';
    el.appendChild(iframe);
    iframesById.set(widgetId, iframe);
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || msg.type !== 'timelinekit:resize' || !msg.wid) return;
    const target = iframesById.get(msg.wid);
    if (target && typeof msg.height === 'number' && msg.height > 100) {
      target.style.height = `${Math.ceil(msg.height)}px`;
    }
  });
})();
