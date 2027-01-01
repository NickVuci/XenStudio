/** Is this the preview of the dev branch, at /XenStudio/dev/? */
export const isPreview = (where = location) => where.hostname === 'nickvuci.github.io' && /^\/XenStudio\/dev\/(index\.html)?$/.test(where.pathname);

// Only the published app has a sibling version marker. Never poll portable builds.
export function watchDeployment(build, capture, restore) {
  if (location.protocol !== 'https:' || location.hostname !== 'nickvuci.github.io' ||
      !/^\/XenStudio\/(dev\/)?(index\.html)?$/.test(location.pathname) ||
      !/^[a-f0-9]{40}$/.test(build)) return;

  const badge = document.createElement('small');
  badge.id = 'deployment-version';
  document.querySelector('#shortcuts .shortcut-panel').append(badge);
  const label = build.slice(0, 7);
  badge.textContent = label;
  badge.title = 'Running XenStudio ' + build;
  const url = new URL(location.href);
  const key = 'xencore:deployment-view';
  try {
    if (url.searchParams.has('xen-build')) {
      const saved = JSON.parse(sessionStorage.getItem(key));
      if (saved?.to === url.searchParams.get('xen-build')) {
        restore(saved.state);
        sessionStorage.removeItem(key);
      }
      if (url.searchParams.get('xen-build') !== build) {
        badge.textContent = label + ' · waiting for fresh page';
        return; // A stale edge response must not create a navigation loop.
      }
      url.searchParams.delete('xen-build');
      window.history.replaceState(window.history.state, '', url);
    }
  } catch { return; }

  let busy = false, lastActivity = Date.now();
  const pointers = new Set();
  for (const type of ['pointerdown','pointerup','pointercancel','keydown','input','wheel']) {
    window.addEventListener(type, e => {
      lastActivity = Date.now();
      if (type === 'pointerdown') pointers.add(e.pointerId);
      if (type === 'pointerup' || type === 'pointercancel') pointers.delete(e.pointerId);
    }, {capture:true, passive:true});
  }
  async function check() {
    if (busy || document.hidden || !navigator.onLine) return;
    busy = true;
    try {
      const response = await fetch('./version.txt?t=' + Date.now(), {
        cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(7000)
      });
      if (!response.ok) return;
      const next = (await response.text()).trim();
      if (!/^[a-f0-9]{40}$/.test(next)) return;
      if (next === build) { badge.textContent = label; return; }
      badge.textContent = label + ' · update available';
      if (document.hidden || pointers.size || Date.now()-lastActivity < 5000 ||
          document.activeElement?.matches('input,textarea,select,[contenteditable]') ||
          document.querySelector('dialog[open],details[open]:not(#sound-advanced),:popover-open')) return;
      const state = capture();
      if (!state) return;
      sessionStorage.setItem(key, JSON.stringify({to:next,state}));
      url.searchParams.set('xen-build',next);
      location.replace(url);
    } catch { /* Offline, storage disabled or deploy in progress. Stay on this build. */ }
    finally { busy = false; }
  }
  setInterval(check, 10000);
  document.addEventListener('visibilitychange', check);
}
