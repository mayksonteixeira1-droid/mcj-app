// Service Worker do app "MCJ Mobile" (antes "MCJ Apontamento") — cache do app
// shell para o app funcionar offline (01/12, tarde).
//
// O preenchimento do formulário já funcionava offline de qualquer forma
// (tudo salvo em localStorage); o que faltava era o próprio APP (HTML, CSS,
// JS, fontes, ícones) conseguir abrir sem internet depois de instalado na
// tela inicial. Estratégia:
//
// - Página principal (navegação): network-first, cai para o cache se não
//   houver conexão — assim, online, o usuário sempre recebe a versão mais
//   nova publicada; offline, recebe a última versão que conseguiu carregar.
// - Demais recursos (CSS/JS/fontes de CDN como Tailwind, Google Fonts, Font
//   Awesome, html2pdf.js, e os ícones do próprio app): cache-first, com
//   atualização em segundo plano (stale-while-revalidate). Ficam
//   disponíveis offline a partir da 2ª visita (a 1ª, online, preenche o
//   cache com tudo que foi carregado).
//
// Nunca intercepta nada que não seja GET — em especial, o envio do PDF ao
// Supabase Storage é feito via supabase-js (fetch de outra origem), que
// passa direto, sem qualquer participação deste arquivo.
//
// IMPORTANTE: sempre que este arquivo OU os arquivos do app shell abaixo
// mudarem de forma relevante, aumente CACHE_VERSION (ex.: 'v2') para forçar
// a limpeza do cache antigo em todos os aparelhos.
// 08/12: renomeado de 'mcj-apontamento-*' para 'mcj-mobile-*' (app virou
// "MCJ Mobile") — isso já invalida sozinho qualquer cache antigo.
const CACHE_VERSION = 'mcj-mobile-v4';

const APP_SHELL = [
  './',
  './index.html',
  './favicon-32.png',
  './apple-touch-icon.png',
  './icon-192-any.png',
  './icon-192-maskable.png'
];

self.addEventListener('install', (event) => {
  // Ativa a nova versão imediatamente, sem esperar todas as abas antigas
  // fecharem — importante para que uma correção publicada chegue rápido.
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL)).catch((err) => {
      // Não derruba a instalação do Service Worker por causa disto — o app
      // ainda funciona online normalmente, só o cache inicial fica incompleto.
      console.warn('[sw] Falha ao pré-cachear o app shell:', err);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Só GET é interceptado. O POST de envio ao Drive (outra origem) passa
  // direto, sem qualquer participação deste Service Worker.
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') {
    // Carregamento da página em si: tenta a rede primeiro (garante sempre a
    // versão mais nova quando há conexão); se falhar (offline), usa o que
    // estiver em cache.
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const copy = resp.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
          return resp;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Demais recursos (próprios do app ou de CDN externos: Tailwind, Google
  // Fonts, Font Awesome, html2pdf.js): cache-first, atualizando em segundo
  // plano sempre que possível (stale-while-revalidate).
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchAndUpdate = fetch(req)
        .then((resp) => {
          // Respostas "opacas" (recursos de outra origem sem CORS) também
          // são cacheáveis normalmente — só não dá para inspecionar o status.
          if (resp && (resp.ok || resp.type === 'opaque')) {
            const copy = resp.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || fetchAndUpdate;
    })
  );
});
