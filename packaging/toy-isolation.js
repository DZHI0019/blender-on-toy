// SPDX-License-Identifier: GPL-3.0-or-later
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));

self.addEventListener('fetch', event => {
  const editor = new URL('editor.html', self.registration.scope);
  if (event.request.mode !== 'navigate' || event.request.url !== editor.href) return;

  event.respondWith((async () => {
    try {
      const data = new URL('editor.data', self.registration.scope);
      const response = await fetch(data.href, {
        mode: 'same-origin', redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const document = await response.text();
      if (!document.includes('<meta name="toy-editor-document" content="blender">')) {
        throw new Error('Invalid editor entry');
      }
      const headers = new Headers(response.headers);
      headers.delete('Content-Encoding');
      headers.delete('Content-Length');
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('Document-Isolation-Policy', 'isolate-and-require-corp');
      return new Response(document, { headers });
    } catch {
      return new Response('无法载入 Blender 编辑器文档，请重新打开作品。', {
        status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
