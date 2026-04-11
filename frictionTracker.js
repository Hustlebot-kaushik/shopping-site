// frictionTracker.js
window.createFrictionTracker = function createFrictionTracker({
  apiUrl, // e.g. "https://your-friction-api.com/api/predict/live/features"
  sessionId,
  userType = "guest",
  flushIntervalMs = 20000, // every 20s
  onPrediction = () => {}, // callback(response)
}) {
  const state = {
    session_id: sessionId,
    total_clicks: 0,
    back_clicks: 0,
    retry_count: 0,
    dwell_time: 0, // seconds
    page_switch_count: 0,
    purchase_count: 0,
    revenue: 0,
    total_errors: 0,
    unique_screens: 0,
    distinct_event_types: 0,
    checkout_events: 0,
    search_events: 0,
    device_type: getDeviceType(),
    browser: getBrowser(),
    user_type: userType,
  };

  const eventTypes = new Set();
  const screens = new Set();
  let lastPagePath = window.location.pathname;
  let pageEnterTs = Date.now();
  let inflight = false;

  function getDeviceType() {
    const ua = navigator.userAgent.toLowerCase();
    if (/mobile|android|iphone/.test(ua)) return "mobile";
    if (/ipad|tablet/.test(ua)) return "tablet";
    return "desktop";
  }

  function getBrowser() {
    const ua = navigator.userAgent;
    if (ua.includes("Edg")) return "edge";
    if (ua.includes("Chrome")) return "chrome";
    if (ua.includes("Firefox")) return "firefox";
    if (ua.includes("Safari")) return "safari";
    return "unknown";
  }

  function markEvent(type) {
    state.total_clicks += 1;
    eventTypes.add(type);
    state.distinct_event_types = eventTypes.size;
  }

  function markScreen(screenId) {
    screens.add(screenId);
    state.unique_screens = screens.size;
  }

  function onRouteChange(newPath) {
    // dwell on previous screen
    const now = Date.now();
    state.dwell_time += Math.round((now - pageEnterTs) / 1000);
    pageEnterTs = now;

    if (newPath !== lastPagePath) state.page_switch_count += 1;
    lastPagePath = newPath;
    markScreen(newPath);
  }

  async function flush() {
    if (inflight) return;
    inflight = true;
    try {
      // update dwell before sending
      const now = Date.now();
      const tempDwell = state.dwell_time + Math.round((now - pageEnterTs) / 1000);

      const payload = {
        ...state,
        dwell_time: tempDwell,
      };

      const res = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      onPrediction(data, res.status);
    } catch (err) {
      console.error("Friction tracker flush error:", err);
    } finally {
      inflight = false;
    }
  }

  // Public API
  const api = {
    trackClick() {
      markEvent("click");
    },
    trackBackClick() {
      markEvent("back");
      state.back_clicks += 1;
    },
    trackRetry() {
      markEvent("retry");
      state.retry_count += 1;
    },
    trackSearch() {
      markEvent("search");
      state.search_events += 1;
    },
    trackCheckout() {
      markEvent("checkout");
      state.checkout_events += 1;
    },
    trackError() {
      markEvent("error");
      state.total_errors += 1;
    },
    trackPurchase(amount = 0) {
      markEvent("purchase");
      state.purchase_count += 1;
      state.revenue += Number(amount) || 0;
    },
    onRouteChange,
    flushNow: flush,
    getState() {
      return { ...state };
    },
    destroy() {
      clearInterval(interval);
      window.removeEventListener("beforeunload", beforeUnloadHandler);
    },
  };

  // init
  markScreen(window.location.pathname);

  const interval = setInterval(flush, flushIntervalMs);

  const beforeUnloadHandler = () => {
    // best effort flush on page exit
    const now = Date.now();
    const tempDwell = state.dwell_time + Math.round((now - pageEnterTs) / 1000);
    const payload = JSON.stringify({ ...state, dwell_time: tempDwell });
    navigator.sendBeacon?.(apiUrl, new Blob([payload], { type: "application/json" }));
  };
  window.addEventListener("beforeunload", beforeUnloadHandler);

  return api;
}