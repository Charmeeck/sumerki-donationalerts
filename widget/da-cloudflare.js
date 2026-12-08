/* Sumerki Cloudflare bridge — diagnostic build 0.3.32 */
'use strict';
(() => {
  const workerBase = String(window.SUMERKI_DA_WORKER || '').replace(/\/+$/, '');
  const params = new URLSearchParams(window.location.search);
  const widgetKey = String(params.get('key') || '').trim();
  const debugMode = params.get('debug') === '1';
  let debugPanel = null;

  function report(message, isError = false) {
    const text = '[Сумерки] ' + String(message);
    if (isError) console.error(text); else console.info(text);
    if (!debugMode) return;
    if (!debugPanel) {
      debugPanel = document.createElement('div');
      debugPanel.id = 'sumerki-bridge-debug';
      Object.assign(debugPanel.style, {
        position: 'fixed', right: '12px', bottom: '12px', zIndex: '2147483647',
        maxWidth: 'min(560px, calc(100vw - 24px))', padding: '9px 12px',
        border: '1px solid #5b7898', borderRadius: '8px',
        background: 'rgba(7, 18, 32, .94)', color: '#eaf4ff',
        font: '12px/1.45 system-ui, sans-serif', whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere', boxShadow: '0 4px 18px rgba(0,0,0,.35)',
        pointerEvents: 'none'
      });
      (document.body || document.documentElement).appendChild(debugPanel);
    }
    debugPanel.textContent = 'Сумерки · диагностика\n' + String(message);
    debugPanel.style.borderColor = isError ? '#d87575' : '#5b7898';
  }

  if (!workerBase) { report('Не задан адрес Worker в config.js.', true); return; }
  if (!widgetKey) { report('Не найден параметр ?key= в URL источника OBS.', true); return; }
  if (!window.SumerkiWidget || typeof window.SumerkiWidget.getState !== 'function' || typeof window.SumerkiWidget.setBaseline !== 'function') {
    report('Мост загружен, но интерфейс window.SumerkiWidget не найден. Проверь основную страницу виджета.', true);
    return;
  }

  let socket = null, retryTimer = null, retryCount = 0, stopped = false;
  let pollTimer = null, pollInFlight = false, lastRealtimeAt = 0;
  report('Мост загружен. Проверяю доступ к серверу…');

  function applyState(state, source, requestStartedAt = 0) {
    if (!state || !window.SumerkiWidget) return;
    const serverCurrent = Number(state.current_amount);
    const serverGoal = Number(state.goal_amount);
    const local = window.SumerkiWidget.getState();
    const localCurrent = Number(local.current);
    if (!Number.isFinite(serverCurrent) || serverCurrent < 0) {
      report('Сервер ответил, но текущая сумма имеет неверный формат.', true);
      return;
    }

    const realtimeDuringPoll = source === 'poll' && requestStartedAt > 0 && lastRealtimeAt > requestStartedAt;
    let action = 'без изменения суммы';
    if (serverCurrent > localCurrent + 0.000001) {
      const increment = serverCurrent - localCurrent;
      action = 'новый прирост +' + Number(increment).toLocaleString('ru-RU');
      window.SumerkiWidget.triggerDonation(increment, 'DonationAlerts', 'server-total:' + serverCurrent);
    } else if (serverCurrent < localCurrent - 0.000001 && !realtimeDuringPoll) {
      action = 'синхронизация базовой суммы';
      window.SumerkiWidget.setBaseline({
        current_amount: serverCurrent,
        goal_amount: serverGoal,
        currency: state.currency || local.currency
      });
    }

    // Only sync goal/currency here. Do not send the current amount again:
    // a duplicate baseline call after triggerDonation() used to replace the
    // queued photo/sound transition with an immediate silent transition.
    window.SumerkiWidget.setBaseline({
      goal_amount: Number.isFinite(serverGoal) && serverGoal > 0 ? serverGoal : undefined,
      currency: state.currency || local.currency
    });

    const after = window.SumerkiWidget.getState();
    const queueInfo = Number(after.queuedStages || 0)
      ? ' · кадров в очереди: ' + Number(after.queuedStages) + ' · до следующего: ' + Number(after.nextPhotoInSeconds || 0).toFixed(1) + ' с'
      : ' · очередь кадров пуста';
    report(
      'API доступен · ' +
      Number(after.current).toLocaleString('ru-RU') + ' / ' +
      Number(after.goal).toLocaleString('ru-RU') + ' ' +
      String(after.currency || '') +
      ' · задержка: ' + Number(after.stageDelaySeconds ?? 30) + ' с' +
      ' · действие: ' + action + queueInfo
    );
  }

  async function loadState() {
    const response = await fetch(workerBase + '/api/state?key=' + encodeURIComponent(widgetKey), { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + response.status));
    return data;
  }

  async function pollState() {
    if (stopped || pollInFlight) return;
    pollInFlight = true;
    const started = Date.now();
    try { applyState(await loadState(), 'poll', started); }
    catch (error) { report('Ошибка API: ' + (error.message || error), true); }
    finally { pollInFlight = false; }
  }

  function startPolling() {
    if (!pollTimer && !stopped) {
      pollState();
      pollTimer = setInterval(pollState, 5000);
    }
  }

  function connect() {
    if (stopped || socket) return;
    const wsBase = workerBase.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    const ws = new WebSocket(wsBase + '/live?key=' + encodeURIComponent(widgetKey));
    socket = ws;
    ws.addEventListener('open', () => { retryCount = 0; report('Live-соединение с сервером открыто.'); });
    ws.addEventListener('message', event => {
      let data;
      try { data = JSON.parse(event.data); } catch (_) { report('Получено непонятное WebSocket-сообщение.', true); return; }
      if (data.type === 'state') {
        applyState(data.state, 'websocket');
        lastRealtimeAt = Date.now();
        return;
      }
      if (data.type === 'donation') {
        lastRealtimeAt = Date.now();
        if (data.current_amount != null) applyState({ current_amount: data.current_amount, goal_amount: data.goal_amount, currency: data.currency }, 'websocket');
        else window.SumerkiWidget.triggerDonation(Number(data.amount), data.username || 'Зритель', 'donationalerts:' + data.id);
        report('Получено live-событие доната.');
        return;
      }
      if (data.type === 'status' && data.state === 'currency-mismatch') report(data.message || 'Донат в другой валюте не засчитан.', true);
    });
    ws.addEventListener('close', event => {
      if (socket === ws) socket = null;
      report('Live-соединение закрыто (код ' + event.code + '). Повторное подключение…', true);
      scheduleReconnect();
    });
    ws.addEventListener('error', () => { report('Ошибка WebSocket live-соединения. Резервная синхронизация API продолжится.', true); try { ws.close(); } catch (_) {} });
  }

  function scheduleReconnect() {
    if (stopped || retryTimer) return;
    const delay = Math.min(30000, 1200 * Math.pow(1.7, retryCount));
    retryCount = Math.min(retryCount + 1, 8);
    retryTimer = setTimeout(() => { retryTimer = null; connect(); }, delay);
  }

  loadState().then(state => {
    applyState(state, 'initial');
    connect();
    startPolling();
  }).catch(error => {
    report('Первичная проверка API не прошла: ' + (error.message || error), true);
    scheduleReconnect();
    startPolling();
  });

  window.addEventListener('beforeunload', () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (pollTimer) clearInterval(pollTimer);
    try { if (socket) socket.close(); } catch (_) {}
  });
})();
