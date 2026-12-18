'use strict';
(() => {
  // Run before third-party scripts. Remove the opaque sign-in result from the address bar immediately.
  const sessionKey = 'bali-cinema-owner-session';
  const runKey = 'bali-cinema-owner-run';
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  let session = fragment.get('owner-session') || '';
  const loginError = fragment.get('owner-error');
  const returningFromLogin = fragment.has('owner-session') || fragment.has('owner-error');
  if (fragment.has('owner-session') || fragment.has('owner-error')) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  try {
    if (!session) session = localStorage.getItem(sessionKey) || sessionStorage.getItem(sessionKey) || '';
    if (session.startsWith('remembered.')) {
      localStorage.setItem(sessionKey,session);
      sessionStorage.removeItem(sessionKey);
    } else if (session) sessionStorage.setItem(sessionKey,session);
  } catch {
    try { if (session) sessionStorage.setItem(sessionKey,session); else session=sessionStorage.getItem(sessionKey)||''; } catch {}
  } // Restricted storage still permits this tab to work in memory.

  const panel = document.getElementById('owner-controls');
  const login = document.getElementById('owner-login');
  const refresh = document.getElementById('owner-refresh');
  const signout = document.getElementById('owner-signout');
  const check = document.getElementById('owner-check');
  const reconnect = document.getElementById('owner-reconnect');
  const status = document.getElementById('owner-status');
  const runLink = document.getElementById('owner-run');
  // Visitors see Settings' help only. The owner panels appear once the owner is on this device (a saved or
  // returning sign-in) and stay for this page view, so a sign-out or rejected session can still be read.
  // Everyone else gets one small "Owner sign-in" link at the bottom.
  const entry = document.getElementById('owner-entry');
  let ownerHere = Boolean(session) || returningFromLogin;
  // Only a sign-in return opens the menu automatically; ordinary browsing stays clear.
  if(returningFromLogin) document.getElementById('settings-menu')?.showPopover?.();
  let service = '', currentRun = null, busy = false, generation = 0;
  let authenticated = false;
  window.CinemaOwner = Object.freeze({api,
    get signedIn() { return authenticated; },
    get hasSavedSignIn() { return Boolean(session); },
    get present() { return ownerHere; },
    reconnect:checkSession,
    get loginUrl() { const url=new URL('/auth/login', service || location.origin); url.searchParams.set('return',location.href.split('#')[0]); return url.href; }
  });
  function saveRun(run) {
    currentRun = run;
    try { if (run) sessionStorage.setItem(runKey, JSON.stringify(run)); else sessionStorage.removeItem(runKey); } catch {}
  }
  function showOwnerPanels() {
    if (authenticated || session) ownerHere = true;
    panel.hidden = !service || !ownerHere;
    entry.hidden = !service || ownerHere;
  }
  function signedIn(value) {
    authenticated = value;
    showOwnerPanels();
    login.hidden = value || Boolean(session);
    refresh.hidden = !value;
    signout.hidden = !value && !session;
    if (!value) check.hidden = true;
    window.dispatchEvent(new Event('cinema:owner-changed'));
  }
  function forgetSession() {
    session = '';
    try { localStorage.removeItem(sessionKey); sessionStorage.removeItem(sessionKey); sessionStorage.removeItem(runKey); } catch {}
    currentRun = null;
    reconnect.hidden=true;
    signedIn(false);
  }
  function showRun(run) {
    if (!run?.id || !/^\d+$/.test(String(run.id))) return;
    runLink.href = `https://github.com/Arthur-Freedom/bali-cinema-map/actions/runs/${run.id}`;
    runLink.hidden = false;
  }
  async function api(path, method='GET', body) {
    const requestedSession=session;
    const response = await fetch(service+path, {method, cache:'no-store', credentials:'omit',
      signal:AbortSignal.timeout(20000), body:body === undefined ? undefined : JSON.stringify(body), headers:{Authorization:`Bearer ${session}`, ...(method==='POST' ? {'Content-Type':'application/json'} : {})}});
    const data = await response.json().catch(()=>({error:'The sign-in service is temporarily unavailable. Try again shortly.'}));
    if (!response.ok) {
      if (response.status === 401 && session===requestedSession) forgetSession();
      const error=new Error(data.error || 'The refresh service could not complete the request.');
      error.status=response.status;
      throw error;
    }
    return data;
  }
  const sleep = milliseconds => new Promise(resolve=>setTimeout(resolve, milliseconds));
  async function watch(run) {
    const token = ++generation;
    busy = true;
    refresh.disabled = true;
    check.hidden = true;
    saveRun(run);
    showRun(run);
    const deadline = Date.now()+10*60*1000;
    try {
      while (token === generation && Date.now() < deadline) {
        const path = run.id ? `/api/runs/${run.id}` : `/api/runs?since=${encodeURIComponent(run.requestedAt)}`;
        run = await api(path);
        if (token !== generation) return;
        saveRun(run);
        showRun(run);
        if (run.status === 'completed') {
          if (run.conclusion !== 'success' && !run.published) {
            saveRun(null);
            throw new Error('Refresh did not finish successfully. The previous listings are still available. Open the GitHub run for details.');
          }
          status.textContent = 'Published. Loading the fresh listings…';
          const cacheDeadline = Date.now()+60000;
          while (token === generation) {
            try {
              await window.CinemaData.reload({since:run.createdAt});
              if (token !== generation) return;
              status.textContent = run.conclusion === 'success' ? 'Movie data updated. You’re viewing the fresh listings.'
                : 'Movie data updated. An archive or notification step needs attention; open the GitHub run for details.';
              saveRun(null);
              return;
            } catch {
              if (Date.now() >= cacheDeadline) throw new Error('Published successfully. The website cache is still updating; check again shortly.');
              await sleep(5000);
            }
          }
          return;
        }
        status.textContent = run.stage || 'Queued on GitHub…';
        await sleep(10000);
      }
      if (token === generation) status.textContent = 'GitHub is taking longer than usual. Check progress again, or open the run.';
    } catch (error) {
      if (token === generation) status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError'
        ? 'Could not reach the refresh service. Your current listings are unchanged. Try again shortly.' : error.message;
    } finally {
      if (token === generation) {
        busy = false;
        refresh.disabled = false;
        check.hidden = !session || !currentRun;
      }
    }
  }
  function startLogin(link) {
    const target = new URL('/auth/login', service);
    target.searchParams.set('return', window.location.href.split('#')[0]);
    link.href = target.href;
  }
  login.addEventListener('click', () => startLogin(login));
  entry.addEventListener('click', () => startLogin(entry));
  refresh.addEventListener('click', async()=>{
    if (busy) return;
    const token = generation;
    busy = true;
    refresh.disabled = true;
    status.textContent = 'Starting the refresh…';
    try {
      const run = await api('/api/refresh', 'POST');
      if (token !== generation || !session) return;
      await watch(run);
    } catch (error) {
      status.textContent = error.name === 'TypeError' || error.name === 'TimeoutError'
        ? 'Could not confirm whether GitHub started the refresh. Try again to reconnect; an active run will be reused.' : error.message;
    } finally { busy = false; refresh.disabled = false; }
  });
  check.addEventListener('click', ()=>{if (currentRun && !busy) watch(currentRun);});
  reconnect.addEventListener('click',checkSession);
  signout.addEventListener('click', async()=>{
    ++generation;
    signout.disabled = true;
    // Revoke the private server session and forget it in every tab on this device.
    const revocation = api('/api/logout', 'POST');
    forgetSession();
    busy = false;
    refresh.disabled = false;
    status.textContent = 'Signed out.';
    try { await revocation; }
    catch { status.textContent = 'Signed out on this device. The service could not confirm remote revocation.'; }
    finally { signout.disabled = false; }
  });
  async function checkSession() {
    const checking=session, token=generation;
    reconnect.hidden=true;
    if (!session) { signedIn(false); return; }
    status.textContent='Checking your saved sign-in…';
    try {
      const owner=await api('/api/session');
      if (checking!==session || token!==generation) return;
      signedIn(true);
      status.textContent=`Signed in as ${owner.login}. `+(owner.persistent
        ? 'Remembered on this device until you sign out. Updates keep you signed in.'
        : 'This older sign-in expires soon. Your next sign-in will be remembered.');
      try { currentRun=JSON.parse(sessionStorage.getItem(runKey)); } catch {}
      if (currentRun?.id || currentRun?.requestedAt) watch(currentRun);
    } catch(error) {
      if (token!==generation) return;
      signedIn(false);
      reconnect.hidden=!session;
      status.textContent=session
        ? 'Your saved sign-in is still here. Could not connect to GitHub right now. Retry connection.'
        : error.message || 'Please sign in with GitHub again.';
    }
  }
  window.addEventListener('storage',event=>{
    if (event.key!==sessionKey && event.key!==null) return;
    ++generation;
    session=event.newValue || '';
    signedIn(false);
    reconnect.hidden=!session;
    if (session && service) checkSession();
    else status.textContent='Signed out on this device.';
  });
  async function init() {
    try {
      const response = await fetch('./owner-refresh-config.json', {cache:'no-store'});
      if (!response.ok) return;
      const config = await response.json();
      if (!config.serviceUrl) return;
      const target = new URL(config.serviceUrl);
      const local = ['localhost', '127.0.0.1'].includes(window.location.hostname) && ['localhost', '127.0.0.1'].includes(target.hostname);
      if (!local && (target.protocol !== 'https:' || target.hostname !== 'bali-cinema-owner-refresh.honeymooninbali.workers.dev')) return;
      service = target.origin;
      login.href = entry.href = service+'/auth/login';
      signedIn(false);
      if (loginError) { status.textContent = loginError; panel.open = true; }
      if (!session) return;
      panel.open = true;
      await checkSession();
    } catch {
      signedIn(false);
      reconnect.hidden=!session;
      status.textContent = session ? 'Your saved sign-in is still here. The service could not be reached. Try reloading shortly.'
        : 'Sign in with GitHub to refresh. Only Arthur-Freedom can start a refresh.';
    }
  }
  init();
})();
