// PWA : enregistrement du Service Worker + modale d'installation
// (Android Chrome via beforeinstallprompt, iOS Safari via instructions guidées).

export function initPWA() {
  // Enregistrement du SW (HTTPS ou localhost requis)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // file:// ou contexte non sécurisé : le jeu fonctionne quand même sans SW.
      });
    });
  }

  const modal = document.getElementById('installModal');
  const btnPrompt = document.getElementById('btnInstallPrompt');
  let deferredPrompt = null;

  const open = () => modal && modal.classList.remove('hidden');
  const close = () => modal && modal.classList.add('hidden');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (btnPrompt) btnPrompt.classList.remove('hidden');
  });

  if (btnPrompt) {
    btnPrompt.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try { await deferredPrompt.userChoice; } catch (_) { /* ignore */ }
        deferredPrompt = null;
        btnPrompt.classList.add('hidden');
        close();
      }
    });
  }

  // Mise en évidence de la section adaptée à l'appareil
  const ua = navigator.userAgent || '';
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const secAndroid = document.getElementById('installAndroid');
  const secIOS = document.getElementById('installIOS');
  const secDesktop = document.getElementById('installDesktop');
  if (secAndroid) secAndroid.style.opacity = isIOS ? '0.45' : '1';
  if (secIOS) secIOS.style.opacity = isIOS ? '1' : '0.45';
  if (secDesktop) secDesktop.style.opacity = isIOS || /android/i.test(ua) ? '0.45' : '1';
  if (isStandalone && btnPrompt) btnPrompt.textContent = '✅ Jeu déjà installé — bon vent !';

  for (const id of ['btnInstall', 'btnInstallSmall']) {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', open);
  }
  for (const id of ['btnCloseInstall', 'btnCloseInstall2']) {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', close);
  }
  if (modal) {
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  return { open, close };
}
