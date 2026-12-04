// 

// Default: Chrome khud icon click par panel khole
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn("Panel behavior setup failed:", err));

  chrome.contextMenus.create({
    id: "open_hyperfill_panel",
    title: "Open HyperFill Panel",
    contexts: ["all"],
  });
});

// Context menu → panel
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "open_hyperfill_panel" && tab?.id) {
    try {
      await chrome.sidePanel.setOptions({
        tabId: tab.id,
        path: "panel.html",
        enabled: true,
      });
      await chrome.sidePanel.open({ tabId: tab.id });
    } catch (err) {
      console.warn("ContextMenu panel open failed:", err);
    }
  }
});

// Backup: icon click par manual open bhi try kar lo (restricted pages skip)
chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (!tab || !tab.id || /^chrome:\/\//i.test(tab.url || "")) {
      console.warn("Cannot open side panel on restricted page:", tab?.url);
      return;
    }
    await chrome.sidePanel.setOptions({
      tabId: tab.id,
      path: "panel.html",
      enabled: true,
    });
    await chrome.sidePanel.open({ tabId: tab.id });
  } catch (e) {
    console.warn("SidePanel manual open failed:", e);
  }
});

// Helper: Check if URL is restricted
function isRestrictedURL(url) {
  if (!url) return true;
  return /^(chrome|chrome-extension|edge|about|moz-extension):\/\//i.test(url);
}

// ---------- Site Mappings (dataset): JSON + storage override ----------
// getSiteMappings: pehle data/site_mappings.json se default, agar storage.siteMappings hai to wo use
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.action === "getSiteMappings") {
    fetch(chrome.runtime.getURL("data/site_mappings.json"))
      .then((r) => r.json())
      .then((data) => {
        let sites = data?.sites || [];
        chrome.storage.local.get(["siteMappings"], (r) => {
          if (Array.isArray(r?.siteMappings) && r.siteMappings.length) sites = r.siteMappings;
          sendResponse({ sites });
        });
      })
      .catch(() => sendResponse({ sites: [] }));
    return true;
  }

  // ---------- Sites Catalog (opener) ----------
  // getSiteCatalog: data/sites_catalog.json se sites list
  if (msg?.action === "getSiteCatalog") {
    fetch(chrome.runtime.getURL("data/sites_catalog.json"))
      .then((r) => r.json())
      .then((data) => {
        const sites = Array.isArray(data?.sites) ? data.sites : [];
        sendResponse({ sites });
      })
      .catch(() => sendResponse({ sites: [] }));
    return true;
  }

  if (msg?.action === "triggerFillOnActiveTab") {
    const { force, profile } = msg;

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      // Check for query errors
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }

      const tab = tabs?.[0];
      if (!tab?.id || isRestrictedURL(tab.url)) {
        sendResponse({ ok: false, error: "Blocked URL (cannot inject)" });
        return;
      }

      chrome.tabs.sendMessage(
        tab.id,
        { action: "autofill", profile, force },
        (resp) => {
          // Check for sendMessage errors
          if (chrome.runtime.lastError) {
            const errorMsg = chrome.runtime.lastError.message;
            // If content script doesn't exist, inject it
            if (errorMsg.includes("Receiving end does not exist") || 
                errorMsg.includes("Could not establish connection")) {
              chrome.scripting.executeScript(
                {
                  target: { tabId: tab.id, allFrames: true },
                  files: ["content/fill.js"],
                },
                () => {
                  // Check for injection errors
                  if (chrome.runtime.lastError) {
                    sendResponse({ 
                      ok: false, 
                      error: `Injection failed: ${chrome.runtime.lastError.message}` 
                    });
                    return;
                  }
                  // Retry after injection
                  setTimeout(() => {
                    chrome.tabs.sendMessage(
                      tab.id,
                      { action: "autofill", profile, force },
                      (retryResp) => {
                        if (chrome.runtime.lastError) {
                          sendResponse({ 
                            ok: false, 
                            error: chrome.runtime.lastError.message 
                          });
                        } else {
                          sendResponse(retryResp || { ok: false, filled: 0 });
                        }
                      }
                    );
                  }, 300);
                }
              );
            } else {
              sendResponse({ ok: false, error: errorMsg });
            }
          } else if (resp) {
            sendResponse(resp);
          } else {
            sendResponse({ ok: false, filled: 0 });
          }
        }
      );
    });

    return true; // async
  }
});

// ---------- Auto Run ----------
// Opens mapped sites in background tabs (at most `parallel` at a time) and fills them.
// The user presses Submit and solves CAPTCHAs; the extension never submits.
// State lives in storage.session so it survives the service worker restarting.
const RUN_KEY = "hfRun";
const DONE_KEY = "hfRunProcessed"; // site ids already opened, so "next batch" skips them
const OPEN_STATES = new Set(["opening", "filled", "captcha", "nofill"]);
const FILL_DELAYS = [400, 1500, 4000]; // SPAs render their forms late

let runLock = Promise.resolve();
// Every change goes through this one queue, so events that arrive together can't overwrite each other.
// fn changes `run` in place; return false to skip saving.
function withRun(fn) {
  const next = runLock.then(async () => {
    const { [RUN_KEY]: run } = await chrome.storage.session.get(RUN_KEY);
    if (!run) return null;
    const keep = await fn(run);
    if (keep !== false) {
      await chrome.storage.session.set({ [RUN_KEY]: run });
      updateBadge(run);
    }
    return run;
  });
  runLock = next.catch((e) => console.warn("Auto Run:", e));
  return next;
}

function updateBadge(run) {
  const n = run.items.filter((i) => i.status === "captcha").length;
  chrome.action.setBadgeText({ text: n ? String(n) : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
}

async function pump(run) {
  if (!run.active) return;
  let open = run.items.filter((i) => OPEN_STATES.has(i.status)).length;
  const opened = [];
  for (const item of run.items) {
    if (open >= run.parallel) break;
    if (item.status !== "queued") continue;
    try {
      const tab = await chrome.tabs.create({ url: item.url, active: false });
      Object.assign(item, { tabId: tab.id, status: "opening" });
      opened.push(item.id);
      open++;
    } catch (e) {
      Object.assign(item, { status: "failed", note: String(e?.message || e) });
    }
  }
  if (opened.length) {
    const { [DONE_KEY]: done = [] } = await chrome.storage.local.get(DONE_KEY);
    await chrome.storage.local.set({ [DONE_KEY]: [...new Set([...done, ...opened])] });
  }
  if (!run.items.some((i) => i.status === "queued" || OPEN_STATES.has(i.status))) run.active = false;
}

const itemForTab = (run, tabId) => run.items.find((i) => i.tabId === tabId && OPEN_STATES.has(i.status));

function sendFill(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { action: "autofill", runner: true }, { frameId: 0 }, (resp) => {
      if (chrome.runtime.lastError) resolve({ missing: true });
      else resolve(resp || {});
    });
  });
}

async function fillRunnerTab(tabId) {
  let filled = 0, captcha = false;
  for (const delay of FILL_DELAYS) {
    await new Promise((r) => setTimeout(r, delay));
    let resp = await sendFill(tabId);
    if (resp.missing) {
      // Content script not in this tab yet (e.g. tab opened before an extension reload)
      try { await chrome.scripting.executeScript({ target: { tabId }, files: ["content/fill.js"] }); } catch {}
      continue;
    }
    filled = Math.max(filled, resp.filled || 0);
    captcha = captcha || !!resp.captcha;
    if (filled && captcha) break;
  }
  await withRun((run) => {
    const item = itemForTab(run, tabId);
    if (!item || item.status !== "opening") return false;
    item.filled = filled;
    item.status = captcha ? "captcha" : filled ? "filled" : "nofill";
  });
  if (captcha) notifyCaptcha(tabId);
}

async function notifyCaptcha(tabId) {
  const { [RUN_KEY]: run } = await chrome.storage.session.get(RUN_KEY);
  const item = run && run.items.find((i) => i.tabId === tabId);
  if (!item) return;
  chrome.notifications.create(`hfcap:${tabId}`, {
    type: "basic",
    iconUrl: "images/hyperfill.png",
    title: `CAPTCHA: ${item.name}`,
    message: "Is tab mein CAPTCHA bharo, phir Submit dabao. Click karke tab kholo.",
    priority: 2,
  });
}

async function focusTab(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith("hfcap:")) return;
  focusTab(Number(id.slice(6))).catch(() => {});
  chrome.notifications.clear(id);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== "complete") return;
  // Fill only on the first load; pages after Submit are left alone
  let start = false;
  withRun((run) => {
    const item = itemForTab(run, tabId);
    if (!item || item.status !== "opening" || item.fillStarted) return false;
    item.fillStarted = start = true;
  }).then(() => { if (start) fillRunnerTab(tabId); });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  withRun(async (run) => {
    const item = itemForTab(run, tabId);
    if (!item) return false;
    item.status = "closed";
    await pump(run);
  });
});

async function runnerMessage(msg, sender) {
  switch (msg.action) {
    case "runnerStart": {
      const { runnerConsent } = await chrome.storage.local.get("runnerConsent");
      if (!runnerConsent) return { ok: false, error: "Pehle permission checkbox tick karo" };
      const { [RUN_KEY]: old } = await chrome.storage.session.get(RUN_KEY);
      if (old?.active) return { ok: false, error: "Ek batch pehle se chal raha hai. Stop karo ya khatam hone do." };
      const run = {
        active: true,
        parallel: Math.min(10, Math.max(1, Number(msg.parallel) || 10)),
        startedAt: Date.now(),
        items: (msg.items || []).map(({ id, name, url }) => ({ id, name, url, status: "queued" })),
      };
      await chrome.storage.session.set({ [RUN_KEY]: run });
      await withRun(pump);
      return { ok: true };
    }
    case "runnerStop":
      await withRun((run) => {
        run.active = false;
        run.items.forEach((i) => { if (i.status === "queued") i.status = "stopped"; });
      });
      return { ok: true };
    case "runnerMark": // Done / Skip from the panel: close the tab and open the next site
      await withRun(async (run) => {
        const item = run.items.find((i) => i.id === msg.id);
        if (!item || !OPEN_STATES.has(item.status)) return false;
        item.status = msg.status === "skipped" ? "skipped" : "done";
        if (item.tabId != null) chrome.tabs.remove(item.tabId).catch(() => {});
        await pump(run);
      });
      return { ok: true };
    case "runnerFocus": {
      const { [RUN_KEY]: run } = await chrome.storage.session.get(RUN_KEY);
      const item = run?.items.find((i) => i.id === msg.id);
      if (item?.tabId != null) await focusTab(item.tabId).catch(() => {});
      return { ok: true };
    }
    case "runnerClear": {
      const { [RUN_KEY]: run } = await chrome.storage.session.get(RUN_KEY);
      if (run?.active) return { ok: false, error: "Batch chal raha hai, pehle Stop karo" };
      await chrome.storage.session.remove(RUN_KEY);
      chrome.action.setBadgeText({ text: "" });
      return { ok: true };
    }
    case "hfCaptcha": { // from a page's content script
      const tabId = sender.tab?.id;
      if (tabId == null) return { ok: false };
      let notify = false;
      await withRun((run) => {
        const item = itemForTab(run, tabId);
        if (!item || item.status === "captcha" || item.status === "opening") return false;
        item.status = "captcha";
        notify = true;
      });
      if (notify) notifyCaptcha(tabId);
      return { ok: true };
    }
  }
  return null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!/^runner|^hfCaptcha$/.test(msg?.action || "")) return;
  runnerMessage(msg, sender).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});
