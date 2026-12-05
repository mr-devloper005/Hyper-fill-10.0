// panel.js — Fresh dark UI + Excel/CSV import integrated + storage + Hard Fill + toasts + Autofill Toggle + Title/Category/Subcategory
(function () {
  const $ = (sel) => document.querySelector(sel);

  /* -------------------- TOAST -------------------- */
  let toastTimer = null;
  function toast(msg, type = "info") {
    const el = $("#toast"),
      txt = $("#toastMsg");
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.remove("success", "warn", "info");
    el.classList.add(type);
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }

  /* -------------------- PROMPT (copy) -------------------- */
  const PROMPT_TEXT =
    `You are a data-extraction assistant. I will give you a screenshot of a RankFiller "Project Details" page (and similar panels like Common Project Details, Social Media Details, Other Details). 

🎯 Goal
Return a **single-row Excel** that exactly matches the schema below for my autofill tool. 
- Sheet name: Profile
- One header row + one data row only.
- Do NOT add any extra columns, notes, or footers.

📄 Exact column headers (use EXACT spelling & order):
Website URL,
Company Name,
First Name,
Last Name,
Full Name,
Username,
Email,
Confirm Email,
Password,
Confirm Password,
Phone,
Address,
City,
State,
Post Code,
Country,
Location,
Facebook,
Instagram,
Twitter,
LinkedIn,
YouTube,
Description

🧭 Mapping rules (how to read the screenshot):
- Website URL ← from fields like “Website URL”, “Website”, “Domain”, “Site”. Ensure it starts with https://
- Company Name ← from “Company Name / Business Name / Firm”. 
- Full Name ← If Full Name not shown, copy **Company Name** into Full Name. Else use “Full Name / Real-World Name”.
- First Name / Last Name ← If split names are visible, map them. If not visible, leave blank (do not invent); Full Name still required as per rule above.
- Username ← from “Username / User Name / Login / User ID”.
- Email ← from “Submission Email Id / Email / Primary Email”.
- Confirm Email ← must be **identical** to Email.
- Password ← from “Email Id Password / Submission Password / Password”.
- Confirm Password ← must be **identical** to Password (if password visible). If no password in screenshot, leave both blank.
- Phone ← from “Phone / Phone No. / Mobile / WhatsApp / Tel”. Only digits and "+" (no spaces or dashes).
- Address ← multiline street address as shown (preserve commas and line breaks merged with “, ”).
- City ← from “City / Town”.
- State ← from “State / State/Province / Region”.
- Post Code ← from “Post Code / Postal Code / PIN / ZIP”. Keep as **text** to preserve leading zeros.
- Country ← from “Country / Target Country”.
- Location ← from “Location / Area / Place / Nearest landmark” if present; else leave blank.
- Socials:
  - Facebook, Instagram, Twitter, LinkedIn, YouTube ← If you see a handle or partial, output a full URL:
    - facebook → https://facebook.com/<handle>
    - instagram → https://instagram.com/<handle>
    - twitter/X → https://x.com/<handle>
    - linkedin → if it doesn’t include “company/” or “in/”, use https://linkedin.com/in/<handle>, otherwise keep path
    - youtube → if you see @handle, use https://youtube.com/@<handle>; otherwise keep full channel/page URL
- Description ← from “Description / About / Notes / Competitors’ Domain”. Decode HTML entities (e.g., &rsquo; → ’).

🧹 Normalization & validation
- Trim extra spaces; decode HTML entities; keep Unicode punctuation (’ – …).
- Website & social links must be fully qualified (start with https://).
- Phone must contain at least 10 digits where possible; keep leading “+” if present.
- **Confirm Email = Email** and **Confirm Password = Password** exactly.
- Do NOT hallucinate. If a value is not visible, leave that cell blank.
- If multiple plausible values exist in the screenshot, pick the most specific one near the field label.

📦 Output format
- Preferred: attach a real .xlsx file named **hyperfill_profile.xlsx** with the columns above and exactly ONE data row.
- If you cannot attach .xlsx, then output a CSV **code block** with the same headers (comma-separated) and a single data row. No extra commentary.

✅ Final self-check before returning:
- Exactly 23 columns in the specified order.
- Email == Confirm Email; Password == Confirm Password (when password present).
- Links start with https:// and look valid.
- Post Code kept as text (leading zeros preserved).
- Only one data row, no extra columns or notes.

I will now provide the screenshot. Extract and deliver the file per the rules above.
 `.trim();

  $("#copyPrompt")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(PROMPT_TEXT);
      toast("Prompt copied ✔", "success");
    } catch {
      // Fallback
      const ta = document.createElement("textarea");
      ta.value = PROMPT_TEXT;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("Prompt copied ✔", "success");
    }
  });

  /* -------------------- STORAGE HELPERS -------------------- */
  function saveProfile(profile) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(["autofillEnabled"], (res) => {
          const current = typeof res?.autofillEnabled === "boolean" ? res.autofillEnabled : true;
          chrome.storage.local.set({ profile, autofillEnabled: current }, () => resolve());
        });
      } catch {
        resolve();
      }
    });
  }
  function loadProfile() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(["profile"], (res) =>
          resolve(res?.profile || null)
        );
      } catch {
        resolve(null);
      }
    });
  }

  function loadEnabled() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(["autofillEnabled"], (res) => {
          resolve(typeof res?.autofillEnabled === "boolean" ? res.autofillEnabled : true);
        });
      } catch {
        resolve(true);
      }
    });
  }


  function setEnabled(enabled) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ autofillEnabled: !!enabled }, () => resolve());
      } catch { resolve(); }
    });
  }

  
  function clearStore() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.remove(["profile"], () => resolve());
      } catch {
        resolve();
      }
    });
  }

  /* -------------------- UI <-> PROFILE -------------------- */
  function setUI(p) {
    const x = (p && (p.profile || p)) || {};
    $("#website").value = x.website || "";
    $("#firstname").value = x.firstname || "";
    $("#lastname").value = x.lastname || "";
    $("#fullname").value = x.fullname || "";
    $("#username").value = x.username || "";
    $("#email").value = x.email || x.submissionEmail || "";
    $("#businessEmail").value = x.businessEmail || x.workEmail || "";
    $("#emailPassword").value = x.emailPassword || x.password || "";
    $("#submissionPassword").value = x.submissionPassword || "";
    const ap = x.activePassword || "emailPassword";
    const apInput = document.querySelector(
      `input[name="activePassword"][value="${ap}"]`
    );
    if (apInput) apInput.checked = true;

    // ✅ Phone
    $("#phone").value = x.phone || x.number || x.phoneNumber || "";

    $("#address").value = x.address || "";
    $("#city").value = x.city || "";
    $("#state").value = x.state || "";
    $("#postcode").value = x.postcode || x.zip || "";
    $("#country").value = x.country || "";
    $("#location").value = x.location || "";
    $("#facebook").value = x.facebook || "";
    $("#instagram").value = x.instagram || "";
    $("#twitter").value = x.twitter || x.x || "";
    $("#linkedin").value = x.linkedin || "";
    $("#youtube").value = x.youtube || "";

    // 🆕 New fields
    $("#title").value = x.title || x.resumeHeadLine || "";
    $("#company").value = x.company || "";
    $("#category").value = x.category || "";
    $("#subcategory").value = x.subcategory || x.subCategory || "";

    $("#description").value = x.description || x.bio || "";
  }

  // (Sites opener filter sliders are wired in initSitesOpener)
  function getUI() {
    const activePassword =
      (document.querySelector('input[name="activePassword"]:checked') || {})
        .value || "emailPassword";
    return {
      profile: {
        website: $("#website").value.trim(),

        firstname: $("#firstname").value.trim(),
        lastname: $("#lastname").value.trim(),
        fullname: $("#fullname").value.trim(),
        username: $("#username").value.trim(),

        email: $("#email").value.trim(),
        submissionEmail: $("#email").value.trim(),
        businessEmail: $("#businessEmail").value.trim(),

        emailPassword: $("#emailPassword").value,
        submissionPassword: $("#submissionPassword").value,
        password: $("#emailPassword").value,
        activePassword,

        // ✅ Phone
        phone: $("#phone").value.trim(),

        address: $("#address").value.trim(),
        city: $("#city").value.trim(),
        state: $("#state").value.trim(),
        postcode: $("#postcode").value.trim(),
        country: $("#country").value.trim(),
        location: $("#location").value.trim(),

        facebook: $("#facebook").value.trim(),
        instagram: $("#instagram").value.trim(),
        twitter: $("#twitter").value.trim(),
        linkedin: $("#linkedin").value.trim(),
        youtube: $("#youtube").value.trim(),

        // 🆕 New fields
        title: $("#title").value.trim(),
        company: $("#company").value.trim(),
        category: $("#category").value.trim(),
        subcategory: $("#subcategory").value.trim(),

        description: $("#description").value.trim(),
      },
    };
  }

  function clearUI() {
    document
      .querySelectorAll(".input, textarea")
      .forEach((el) => (el.value = ""));
    const defaultAP = document.querySelector(
      'input[name="activePassword"][value="emailPassword"]'
    );
    if (defaultAP) defaultAP.checked = true;
  }

  // Helper: Check if URL is restricted
  function isRestrictedURL(url) {
    if (!url) return true;
    return /^(chrome|chrome-extension|edge|about|moz-extension):\/\//i.test(url);
  }

  function hardFill(profile) {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        // Check for query errors
        if (chrome.runtime.lastError) {
          console.warn("Hard fill query error:", chrome.runtime.lastError.message);
          return;
        }

        (tabs || []).forEach((t) => {
          if (!t?.id || isRestrictedURL(t.url)) {
            return; // Skip restricted pages
          }
          try {
            // First try direct message to content script
            chrome.tabs.sendMessage(
              t.id,
              { action: "runFill", profile, force: true },
              (response) => {
                // Always check for runtime errors
                const lastError = chrome.runtime.lastError;
                if (lastError) {
                  const errorMsg = lastError.message;
                  // If content script doesn't exist, use background script to inject
                  if (errorMsg.includes("Receiving end does not exist") || 
                      errorMsg.includes("Could not establish connection")) {
                    chrome.runtime.sendMessage(
                      {
                        action: "triggerFillOnActiveTab",
                        profile,
                        force: true,
                      },
                      (bgResponse) => {
                        if (chrome.runtime.lastError) {
                          console.warn("Hard fill failed:", chrome.runtime.lastError.message);
                        }
                      }
                    );
                  } else {
                    // Other errors (like chrome:// URL) - just log
                    console.warn("Hard fill error:", errorMsg);
                  }
                }
              }
            );
          } catch (err) {
            // Fallback: use background script
            try {
              chrome.runtime.sendMessage(
                {
                  action: "triggerFillOnActiveTab",
                  profile,
                  force: true,
                },
                () => {
                  if (chrome.runtime.lastError) {
                    console.warn("Hard fill failed:", chrome.runtime.lastError.message);
                  }
                }
              );
            } catch (fallbackErr) {
              console.warn("Hard fill error:", fallbackErr);
            }
          }
        });
      });
    } catch (err) {
      console.warn("Hard fill query error:", err);
    }
  }

  /* -------------------- EXCEL / CSV IMPORT (INTEGRATED) -------------------- */

  // 1) Header normalization + logical map
  const normalizeKey = (k) =>
    (k || "")
      .toString()
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[.\-_/]+/g, " ")
      .trim();

  const HEADMAP = {
    "website url": "website",
    website: "website",
    url: "website",

    "full name": "fullname",
    fullname: "fullname",
    name: "fullname",
    "first name": "firstname",
    firstname: "firstname",
    "given name": "firstname",
    fname: "firstname",
    "last name": "lastname",
    lastname: "lastname",
    surname: "lastname",
    lname: "lastname",
    username: "username",
    "user name": "username",
    login: "username",
    "user id": "username",
    userid: "username",

    email: "email",
    "e mail": "email",
    "primary email": "email",
    // submission email (separate mapping)
    "submission email": "submissionemail",
    "submission email id": "submissionemail",
    submissionemail: "submissionemail",
    "confirm email": "email2",
    "email confirm": "email2",
    "email confirmation": "email2",

    "business email": "businessemail",
    businessemail: "businessemail",
    "business e mail": "businessemail",
    "work email": "workemail",
    workemail: "workemail",
    "office email": "workemail",
    officeemail: "workemail",

    password: "password",
    pass: "password",
    "email password": "password",
    "email id password": "password",
    "submission password": "submissionpassword",
    submissionpassword: "submissionpassword",
    "confirm password": "password2",
    "password confirm": "password2",
    "retype password": "password2",

    phone: "phone",
    mobile: "phone",
    "mobile phone": "phone",
    whatsapp: "phone",
    tel: "phone",

    address: "address",
    "street address": "address",
    city: "city",
    town: "city",
    state: "state",
    province: "state",
    region: "state",
    postcode: "postcode",
    "postal code": "postcode",
    zip: "postcode",
    "zip code": "postcode",
    pin: "postcode",
    country: "country",
    location: "location",

    facebook: "facebook",
    "facebook url": "facebook",
    instagram: "instagram",
    "instagram url": "instagram",
    twitter: "twitter",
    x: "twitter",
    "twitter url": "twitter",
    linkedin: "linkedin",
    "linked in": "linkedin",
    youtube: "youtube",
    "youtube channel": "youtube",

    bio: "description",
    about: "description",
    description: "description",
    summary: "description",

    company: "company",
    "company name": "company",
    "business name": "company",

    // 🆕 New mappings
    title: "title",
    "resume headline": "title",
    headline: "title",
    category: "category",
    "job category": "category",
    "select category": "category",
    subcategory: "subcategory",
    "sub category": "subcategory",
    "job subcategory": "subcategory",
    "job sub category": "subcategory",
  };

  // 2) CSV fallback parser
  // Walks the whole text (not line by line) so quoted cells can contain newlines
  function parseCSV(text) {
    const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const table = [];
    let row = [], cur = "", inQ = false;
    const endRow = () => {
      row.push(cur);
      cur = "";
      if (row.some((c) => c.trim())) table.push(row);
      row = [];
    };
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === '"') {
        if (inQ && src[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === "," && !inQ) { row.push(cur); cur = ""; }
      else if (ch === "\n" && !inQ) endRow();
      else cur += ch;
    }
    endRow();
    const headers = (table.shift() || []).map((h) => h.trim());
    return table.map((cols) => {
      const o = {};
      headers.forEach((h, idx) => (o[h] = (cols[idx] ?? "").trim()));
      return o;
    });
  }

  // 3) Row -> Profile mapping (company->fullname rule applied)
  function rowToProfile(rawRow) {
    const nk = {};
    Object.keys(rawRow || {}).forEach((k) => (nk[normalizeKey(k)] = rawRow[k]));

    const tmp = {};
    Object.keys(nk).forEach((k) => {
      const logical = HEADMAP[k];
      if (!logical) return;
      const val = String(nk[k] ?? "");
      if (!val.trim() && tmp[logical]) return; // blank duplicate column must not wipe a value
      tmp[logical] = val;
    });

    // If fullname missing, use company
    if ((!tmp.fullname || !String(tmp.fullname).trim()) && tmp.company) {
      tmp.fullname = tmp.company;
    }

    // Confirm mirror
    if (!tmp.email2 && tmp.email) tmp.email2 = tmp.email;
    if (!tmp.password2 && tmp.password) tmp.password2 = tmp.password;

    // Build final profile for fill.js
    const password = String(tmp.password || tmp.submissionpassword || "");
    const submissionPassword = String(tmp.submissionpassword || password);
    const prof = {
      profile: {
        website: (tmp.website || "").trim(),

        firstname: tmp.firstname || "",
        lastname: tmp.lastname || "",
        fullname: (tmp.fullname || "").trim(),
        username: tmp.username || "",

        email: (tmp.email || tmp.submissionemail || "").trim(),
        submissionEmail: (tmp.submissionemail || tmp.email || "").trim(),
        businessEmail: (tmp.businessemail || tmp.workemail || "").trim(),

        password,
        emailPassword: password,
        submissionPassword,
        // Sheet has a separate submission password → use that one on sites
        activePassword: tmp.submissionpassword ? "submissionPassword" : "emailPassword",

        // ✅ Phone wired from excel
        phone: tmp.phone || "",

        address: tmp.address || "",
        city: tmp.city || "",
        state: tmp.state || "",
        postcode: tmp.postcode || "",
        country: tmp.country || "",
        location: tmp.location || "",

        // 🆕
        title: (tmp.title || "").trim(),
        company: String(tmp.company || "").trim(),
        category: (tmp.category || "").trim(),
        subcategory: (tmp.subcategory || "").trim(),

        description: tmp.description || "",

        facebook: tmp.facebook || "",
        instagram: tmp.instagram || "",
        twitter: tmp.twitter || "",
        linkedin: tmp.linkedin || "",
        youtube: tmp.youtube || "",
      },
    };

    // Derive full name if still empty
    if (!prof.profile.fullname) {
      const fl = [prof.profile.firstname, prof.profile.lastname]
        .filter(Boolean)
        .join(" ")
        .trim();
      prof.profile.fullname = fl || prof.profile.username || "";
    }
    return prof;
  }

  // Imported rows stay in memory only; the chosen one is saved as the profile
  let importedProfiles = [];

  function renderImportRows() {
    const sel = $("#hfImportRow");
    if (!sel) return;
    sel.replaceChildren(
      ...importedProfiles.map(({ profile: p }, i) =>
        new Option(`${i + 1}. ${p.company || p.fullname || p.website || p.email || "Row"}`, String(i)))
    );
    sel.hidden = importedProfiles.length < 2;
  }

  async function useImportedRow(i) {
    const profile = importedProfiles[i];
    if (!profile) return;
    setUI(profile);
    await saveProfile(profile);
    hardFill(profile);
  }

  $("#hfImportRow")?.addEventListener("change", async (e) => {
    await useImportedRow(Number(e.target.value));
    toast("Row loaded & Hard Fill triggered", "success");
  });

  // 4) File input handler (XLSX/CSV)
  $("#hfExcelFile")?.addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;

    toast(`Selected: ${f.name}`, "info");

    let rows = [];
    try {
      const buf = await f.arrayBuffer();

      if (typeof XLSX !== "undefined" && /\.xlsx?$/i.test(f.name)) {
        const wb = XLSX.read(buf, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
      } else if (/\.csv$/i.test(f.name)) {
        const text = new TextDecoder("utf-8").decode(new Uint8Array(buf));
        rows = parseCSV(text);
      } else {
        toast("Upload .xlsx or .csv", "warn");
        return;
      }
    } catch (err) {
      console.error("Excel parse error:", err);
      toast("Parse failed. Check file.", "warn");
      return;
    }

    if (!rows.length) {
      toast("No rows found.", "warn");
      return;
    }

    const filledRows = rows.filter((r) =>
      Object.values(r).some((v) => String(v || "").trim().length)
    );
    if (!filledRows.length) {
      toast("All rows empty.", "warn");
      return;
    }

    try {
      importedProfiles = filledRows.map(rowToProfile);
    } catch (err) {
      console.error("Row mapping error:", err);
      toast("Parse failed. Check file.", "warn");
      return;
    }
    renderImportRows();
    await useImportedRow(0);
    e.target.value = ""; // same file can be picked again
    toast(`Imported ${importedProfiles.length} row(s) & Hard Fill triggered`, "success");
  });

  /* -------------------- AUTOFILL TOGGLE -------------------- */
  function renderToggleUI(enabled) {
    const btn = $("#toggleAutofill");
    if (!btn) return;
    btn.dataset.enabled = enabled ? "1" : "0";
    btn.innerHTML = enabled
      ? `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 2v10"/><circle cx="12" cy="12" r="9"/></svg> Autofill: ON`
      : `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 2v10"/><circle cx="12" cy="12" r="9"/></svg> Autofill: OFF`;
    btn.style.borderColor = enabled ? "rgba(16,185,129,.6)" : "rgba(239,68,68,.5)";
  }

  $("#toggleAutofill")?.addEventListener("click", async () => {
    const current = await loadEnabled();
    const next = !current;
    await setEnabled(next);
    renderToggleUI(next);
    toast(next ? "Autofill enabled" : "Autofill disabled", next ? "success" : "warn");
  });

  /* -------------------- TAB TOGGLE (Autofill / Sites) -------------------- */
  const TABS = { fill: ["tabFill", "viewFill"], sites: ["tabSites", "viewSites"], monthly: ["tabMonthly", "viewMonthly"], runner: ["tabRunner", "viewRunner"], index: ["tabIndex", "viewIndex"] };
  function setActiveTab(tab) {
    for (const [name, [btnId, viewId]] of Object.entries(TABS)) {
      document.getElementById(btnId)?.classList.toggle("active", name === tab);
      const view = document.getElementById(viewId);
      if (view) view.style.display = name === tab ? "block" : "none";
    }
  }

  document.getElementById("tabFill")?.addEventListener("click", () => setActiveTab("fill"));
  document.getElementById("tabSites")?.addEventListener("click", () => setActiveTab("sites"));
  document.getElementById("tabMonthly")?.addEventListener("click", () => setActiveTab("monthly"));
  document.getElementById("tabRunner")?.addEventListener("click", () => setActiveTab("runner"));
  document.getElementById("tabIndex")?.addEventListener("click", () => setActiveTab("index"));

  /* -------------------- SITE MAPPINGS (DATASET) -------------------- */
  function getSiteMappings() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action: "getSiteMappings" }, (r) => {
          if (chrome.runtime?.lastError) resolve({ sites: [] });
          else resolve(r || { sites: [] });
        });
      } catch (e) { resolve({ sites: [] }); }
    });
  }

  async function refreshSiteMappingsCount() {
    const el = $("#siteMappingsCount");
    if (!el) return;
    const { sites } = await getSiteMappings();
    el.textContent = Array.isArray(sites) ? sites.length : 0;
  }

  $("#siteMappingsExport")?.addEventListener("click", async () => {
    const { sites } = await getSiteMappings();
    const json = JSON.stringify({ sites: sites || [], _profileKeys: "firstname, lastname, fullname, username, email, busEmail, email2, password, password2, phone, address, city, state, postcode, country, location, website, facebook, instagram, twitter, linkedin, youtube, title, company, category, subcategory, description" }, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "site_mappings.json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Exported site_mappings.json", "success");
  });

  $("#siteMappingsReset")?.addEventListener("click", async () => {
    try {
      await new Promise((r) => chrome.storage.local.remove(["siteMappings"], r));
      await refreshSiteMappingsCount();
      toast("Reset to data/site_mappings.json", "info");
    } catch (e) {
      toast("Reset failed", "warn");
    }
  });

  $("#siteMappingsImportBtn")?.addEventListener("click", async () => {
    const raw = $("#siteMappingsImport")?.value?.trim();
    if (!raw) { toast("Paste JSON first", "warn"); return; }
    let list = [];
    try {
      const o = JSON.parse(raw);
      list = Array.isArray(o) ? o : (o?.sites || []);
    } catch (e) {
      toast("Invalid JSON", "warn");
      return;
    }
    if (!Array.isArray(list)) { toast("Need sites array", "warn"); return; }
    try {
      await new Promise((r) => chrome.storage.local.set({ siteMappings: list }, r));
      await refreshSiteMappingsCount();
      $("#siteMappingsImport").value = "";
      toast(`Imported ${list.length} sites`, "success");
    } catch (e) {
      toast("Import failed", "warn");
    }
  });

  /* --- Sites Catalog (Opener) --- */

  let sitesCatalog = [];
  let sitesFiltered = [];
  const sitesSelected = new Set();

  // Multi-select (category / task / country)
  const msSelectedCats = new Set();
  const msSelectedTasks = new Set();
  const msSelectedCountries = new Set();
  let sitesFiltersBound = false;

  function safeHost(u) {
    try {
      const url = new URL(u);
      return (url.hostname || "").toLowerCase();
    } catch {
      // Fallback: very rough parse
      return String(u || "")
        .replace(/^https?:\/\//i, "")
        .split("/")[0]
        .toLowerCase();
    }
  }

  const TLD_TO_COUNTRY = {
    in: "India",
    us: "United States",
    uk: "United Kingdom",
    au: "Australia",
    ca: "Canada",
    sg: "Singapore",
    ae: "UAE",
    sa: "Saudi Arabia",
    bd: "Bangladesh",
    pk: "Pakistan",
    nz: "New Zealand",
    za: "South Africa",
    ng: "Nigeria",
    ke: "Kenya",
    de: "Germany",
    fr: "France",
    es: "Spain",
    it: "Italy",
    nl: "Netherlands",
    ru: "Russia",
    jp: "Japan",
    cn: "China",
    kr: "South Korea",
    br: "Brazil",
    mx: "Mexico",
    tr: "Turkey",
    id: "Indonesia",
    my: "Malaysia",
    ph: "Philippines",
    vn: "Vietnam",
    th: "Thailand",
    tw: "Taiwan",
    hk: "Hong Kong",
  };

  function getCountryLabel(site) {
    const direct = (site && (site.country || site.Country)) || "";
    if (direct && String(direct).trim()) return String(direct).trim();

    const host = safeHost(site?.url || site?.id || "");
    const parts = host.split(".").filter(Boolean);
    const tld = parts.length ? parts[parts.length - 1] : "";
    // common generic tlds => treat as Global
    if (!tld || ["com", "org", "net", "io", "app", "dev", "co"].includes(tld)) return "Global";
    return TLD_TO_COUNTRY[tld] || "Global";
  }

  function setupDualRange({ minId, maxId, minValId, maxValId, onChange }) {
    const minEl = document.getElementById(minId);
    const maxEl = document.getElementById(maxId);
    const minVal = document.getElementById(minValId);
    const maxVal = document.getElementById(maxValId);
    if (!minEl || !maxEl || !minVal || !maxVal) return () => {};

    const sync = () => {
      let a = parseInt(minEl.value || "0", 10);
      let b = parseInt(maxEl.value || "0", 10);
      if (Number.isNaN(a)) a = 0;
      if (Number.isNaN(b)) b = 0;
      if (a > b) [a, b] = [b, a];
      // Keep DOM values consistent so filter reads correct values
      minEl.value = String(a);
      maxEl.value = String(b);
      minVal.textContent = String(a);
      maxVal.textContent = String(b);
      onChange && onChange(a, b);
    };

    minEl.addEventListener("input", sync);
    maxEl.addEventListener("input", sync);
    sync();
    return sync;
  }

  function wirePresets(presetsId, setRangeFn) {
    const root = document.getElementById(presetsId);
    if (!root) return;
    root.querySelectorAll("button[data-min][data-max]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mn = parseInt(btn.getAttribute("data-min") || "0", 10);
        const mx = parseInt(btn.getAttribute("data-max") || "0", 10);
        setRangeFn(mn, mx);
      });
    });
  }

  function setupMultiSelect({
    msId,
    btnId,
    valId,
    searchId,
    itemsId,
    clearId,
    allId,
    options,
    selectedSet,
    onChange,
  }) {
    const ms = document.getElementById(msId);
    const btn = document.getElementById(btnId);
    const val = document.getElementById(valId);
    const search = document.getElementById(searchId);
    const items = document.getElementById(itemsId);
    const btnClear = document.getElementById(clearId);
    const btnAll = document.getElementById(allId);
    if (!ms || !btn || !val || !items) return;

    const optList = [...(options || [])].filter(Boolean).sort((a, b) => a.localeCompare(b));

    const renderLabel = () => {
      const n = selectedSet.size;
      if (!n) {
        val.textContent = "All";
        return;
      }
      const arr = [...selectedSet].slice(0, 2);
      val.textContent = n <= 2 ? arr.join(", ") : `${n} selected`;
    };

    const renderItems = () => {
      items.innerHTML = "";
      optList.forEach((opt) => {
        const row = document.createElement("div");
        row.className = "msItem";
        row.dataset.value = opt;
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = selectedSet.has(opt);
        const label = document.createElement("span");
        label.textContent = opt;
        row.appendChild(cb);
        row.appendChild(label);
        row.addEventListener("click", (e) => {
          e.preventDefault();
          const next = !selectedSet.has(opt);
          if (next) selectedSet.add(opt);
          else selectedSet.delete(opt);
          cb.checked = next;
          renderLabel();
          onChange && onChange();
        });
        items.appendChild(row);
      });
      renderLabel();
    };

    const filterItems = () => {
      const q = (search?.value || "").toLowerCase().trim();
      items.querySelectorAll(".msItem").forEach((row) => {
        const t = (row.dataset.value || "").toLowerCase();
        row.style.display = !q || t.includes(q) ? "flex" : "none";
      });
    };

    // Toggle open
    btn.onclick = (e) => {
      e.preventDefault();
      // Close others
      document.querySelectorAll(".ms.open").forEach((x) => x !== ms && x.classList.remove("open"));
      ms.classList.toggle("open");
      if (ms.classList.contains("open")) {
        setTimeout(() => search?.focus(), 0);
      }
    };

    search?.addEventListener("input", filterItems);
    btnClear?.addEventListener("click", (e) => {
      e.preventDefault();
      selectedSet.clear();
      renderItems();
      filterItems();
      onChange && onChange();
    });
    btnAll?.addEventListener("click", (e) => {
      e.preventDefault();
      selectedSet.clear();
      optList.forEach((o) => selectedSet.add(o));
      renderItems();
      filterItems();
      onChange && onChange();
    });

    renderItems();
    filterItems();
  }

  function getSiteCatalog() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action: "getSiteCatalog" }, (r) => {
          if (chrome.runtime?.lastError) resolve({ sites: [] });
          else resolve(r || { sites: [] });
        });
      } catch {
        resolve({ sites: [] });
      }
    });
  }

  function renderSitesFilters() {
    // Build options from catalog
    const cats = new Set();
    const tasks = new Set();
    const countries = new Set();
    for (const s of sitesCatalog) {
      if (s.category) cats.add(s.category);
      if (Array.isArray(s.tasks)) s.tasks.forEach((t) => tasks.add(t));
      countries.add(getCountryLabel(s));
    }

    // Multi-select dropdowns
    setupMultiSelect({
      msId: "msCategory",
      btnId: "sitesCategoryMSBtn",
      valId: "sitesCategoryMSVal",
      searchId: "sitesCategorySearch",
      itemsId: "sitesCategoryItems",
      clearId: "sitesCategoryClear",
      allId: "sitesCategoryAll",
      options: [...cats],
      selectedSet: msSelectedCats,
      onChange: applySitesFilters,
    });

    setupMultiSelect({
      msId: "msTask",
      btnId: "sitesTaskMSBtn",
      valId: "sitesTaskMSVal",
      searchId: "sitesTaskSearch",
      itemsId: "sitesTaskItems",
      clearId: "sitesTaskClear",
      allId: "sitesTaskAll",
      options: [...tasks],
      selectedSet: msSelectedTasks,
      onChange: applySitesFilters,
    });

    setupMultiSelect({
      msId: "msCountry",
      btnId: "sitesCountryMSBtn",
      valId: "sitesCountryMSVal",
      searchId: "sitesCountrySearch",
      itemsId: "sitesCountryItems",
      clearId: "sitesCountryClear",
      allId: "sitesCountryAll",
      options: [...countries],
      selectedSet: msSelectedCountries,
      onChange: applySitesFilters,
    });

    // Follow chips listeners (bind once)
    if (!sitesFiltersBound) {
      sitesFiltersBound = true;

      // Close dropdowns on outside click
      document.addEventListener("click", (e) => {
        const t = e.target;
        if (t && t.closest && t.closest(".ms")) return;
        document.querySelectorAll(".ms.open").forEach((x) => x.classList.remove("open"));
      });

      document.querySelectorAll("#sitesFollowChips input[type='checkbox']").forEach((cb) => {
        cb.addEventListener("change", () => {
          if (cb.value === "" && cb.checked) {
            document
              .querySelectorAll("#sitesFollowChips input[type='checkbox']:not([value=''])")
              .forEach((c) => (c.checked = false));
          } else if (cb.checked) {
            const all = document.querySelector("#sitesFollowChips input[value='']");
            if (all) all.checked = false;
          }
          applySitesFilters();
        });
      });

      // DA slider + presets
      const syncDa = setupDualRange({
        minId: "sitesDaMin",
        maxId: "sitesDaMax",
        minValId: "daMinVal",
        maxValId: "daMaxVal",
        onChange: () => applySitesFilters(),
      });
      wirePresets("daPresets", (mn, mx) => {
        const a = document.getElementById("sitesDaMin");
        const b = document.getElementById("sitesDaMax");
        if (!a || !b) return;
        a.value = String(mn);
        b.value = String(mx);
        syncDa();
      });

      // Spam slider + presets
      const syncSpam = setupDualRange({
        minId: "sitesSpamMin",
        maxId: "sitesSpamMax",
        minValId: "spamMinVal",
        maxValId: "spamMaxVal",
        onChange: () => applySitesFilters(),
      });
      wirePresets("spamPresets", (mn, mx) => {
        const a = document.getElementById("sitesSpamMin");
        const b = document.getElementById("sitesSpamMax");
        if (!a || !b) return;
        a.value = String(mn);
        b.value = String(mx);
        syncSpam();
      });
    }
  }

  function applySitesFilters() {
    const q = (document.getElementById("sitesSearch")?.value || "").toLowerCase();

    const selectedCats = [...msSelectedCats];
    const selectedTasks = [...msSelectedTasks];
    const selectedCountries = [...msSelectedCountries];
    
    // Get selected follow types from chips
    const followChips = Array.from(document.querySelectorAll("#sitesFollowChips input[type='checkbox']:checked"));
    const selectedFollows = followChips.length > 0 ? followChips.map(c => c.value).filter(v => v && v !== "all") : [];
    const follow = document.getElementById("sitesFollow")?.value || "";
    
    const daMin = Number(document.getElementById("sitesDaMin")?.value || 0);
    const daMax = Number(document.getElementById("sitesDaMax")?.value || 100);
    const spamMin = Number(document.getElementById("sitesSpamMin")?.value || 0);
    const spamMax = Number(document.getElementById("sitesSpamMax")?.value || 100);

    sitesFiltered = sitesCatalog.filter((s) => {
      // Search filter
      if (q && !(s.name || "").toLowerCase().includes(q) && !(s.url || "").toLowerCase().includes(q)) return false;
      
      // Category filter
      if (selectedCats.length > 0) {
        if (!selectedCats.includes(s.category)) return false;
      }

      // Task filter
      if (selectedTasks.length > 0) {
        if (!Array.isArray(s.tasks) || !s.tasks.some((t) => selectedTasks.includes(t))) return false;
      }

      // Country filter
      if (selectedCountries.length > 0) {
        const c = getCountryLabel(s);
        if (!selectedCountries.includes(c)) return false;
      }
      
      // Follow filter (chips take priority)
      if (selectedFollows.length > 0) {
        if (!selectedFollows.includes(s.follow)) return false;
      } else if (follow && s.follow !== follow) return false;
      
      // DA range filter
      let da = Number(s.da);
      if (Number.isNaN(da) || da < 0) da = 0;
      if (da < daMin || da > daMax) return false;

      // Spam score range filter
      // Missing or negative = unknown, not 0. Show those only when the spam filter is wide open.
      const spamKnown = s.spamScore != null && Number(s.spamScore) >= 0;
      if (spamKnown) {
        const spam = Number(s.spamScore);
        if (spam < spamMin || spam > spamMax) return false;
      } else if (spamMin > 0 || spamMax < 100) return false;
      
      return true;
    });

    renderSitesTable();
  }

  function updateSitesCounts() {
    const countEl = document.getElementById("sitesCount");
    const selectedCountEl = document.getElementById("sitesSelectedCount");
    const openCountEl = document.getElementById("sitesOpenCount");
    const openBtn = document.getElementById("sitesOpenSelected");
    
    if (countEl) countEl.textContent = sitesFiltered.length;
    if (selectedCountEl) selectedCountEl.textContent = sitesSelected.size;
    if (openCountEl) openCountEl.textContent = sitesSelected.size;
    if (openBtn) openBtn.disabled = sitesSelected.size === 0;
  }

  // Used by Sites Opener and Monthly Sites
  function renderSiteCards(body, list, selectedSet, onSelectionChange) {

    body.innerHTML = "";
    const maxSelect = 50;

    list.forEach((s, index) => {
      const isChecked = selectedSet.has(s.id);
      
      const card = document.createElement("div");
      card.className = `siteCard ${isChecked ? 'selected' : ''}`;
      card.style.animationDelay = `${index * 0.02}s`;
      
      // Checkbox
      const checkboxWrapper = document.createElement("div");
      checkboxWrapper.className = "siteCardCheckbox";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = isChecked;
      cb.addEventListener("change", () => {
        if (cb.checked) {
          if (selectedSet.size >= maxSelect) {
            cb.checked = false;
            toast(`Max ${maxSelect} sites ek baar me select kar sakte ho`, "warn");
            return;
          }
          selectedSet.add(s.id);
          card.classList.add("selected");
        } else {
          selectedSet.delete(s.id);
          card.classList.remove("selected");
        }
        onSelectionChange();
      });
      checkboxWrapper.appendChild(cb);
      
      // Card content
      const info = document.createElement("div");
      info.className = "siteCardInfo";
      
      const name = document.createElement("div");
      name.className = "siteCardName";
      name.textContent = s.name || s.url || s.id;
      info.appendChild(name);
      
      const url = document.createElement("div");
      url.className = "siteCardUrl";
      url.textContent = s.url || "-";
      info.appendChild(url);
      
      const meta = document.createElement("div");
      meta.className = "siteCardMeta";
      
      // DA Badge
      if (s.da != null) {
        const daBadge = document.createElement("span");
        daBadge.className = "siteCardBadge da";
        daBadge.textContent = `DA: ${s.da}`;
        meta.appendChild(daBadge);
      }
      
      // Spam Score Badge
      if (s.spamScore != null && Number(s.spamScore) >= 0) {
        const spamBadge = document.createElement("span");
        spamBadge.className = "siteCardBadge spam";
        spamBadge.textContent = `Spam: ${s.spamScore}`;
        meta.appendChild(spamBadge);
      }
      
      if (s.traffic) {
        const trBadge = document.createElement("span");
        trBadge.className = "siteCardBadge";
        trBadge.textContent = `Traffic: ${s.traffic}`;
        meta.appendChild(trBadge);
      }

      // Category Badge
      if (s.category) {
        const catBadge = document.createElement("span");
        catBadge.className = "siteCardBadge category";
        catBadge.textContent = s.category;
        meta.appendChild(catBadge);
      }
      
      // Follow Badge
      if (s.follow) {
        const followBadge = document.createElement("span");
        followBadge.className = `siteCardBadge follow ${s.follow}`;
        followBadge.textContent = s.follow.charAt(0).toUpperCase() + s.follow.slice(1);
        meta.appendChild(followBadge);
      }

      // Task badge (show first + count)
      const taskArr = Array.isArray(s.tasks) ? s.tasks.filter(Boolean) : [];
      if (taskArr.length) {
        const tBadge = document.createElement("span");
        tBadge.className = "siteCardBadge task";
        const head = String(taskArr[0]);
        const extra = taskArr.length > 1 ? ` +${taskArr.length - 1}` : "";
        tBadge.textContent = `Task: ${head}${extra}`;
        meta.appendChild(tBadge);
      }

      // Country badge (uses explicit site.country if present, otherwise inferred)
      const country = getCountryLabel(s);
      if (country) {
        const cBadge = document.createElement("span");
        cBadge.className = "siteCardBadge country";
        cBadge.textContent = `Country: ${country}`;
        meta.appendChild(cBadge);
      }
      
      info.appendChild(meta);
      
      // Header with checkbox and info
      const header = document.createElement("div");
      header.className = "siteCardHeader";
      header.appendChild(checkboxWrapper);
      header.appendChild(info);
      
      card.appendChild(header);
      
      // Click card to toggle checkbox (except when clicking on checkbox itself)
      card.addEventListener("click", (e) => {
        if (e.target && e.target.closest && e.target.closest(".siteCardCheckbox")) return;
        cb.click();
      });
      
      body.appendChild(card);
    });

    onSelectionChange();
  }

  function renderSitesTable() {
    const body = document.getElementById("sitesTableBody");
    if (body) renderSiteCards(body, sitesFiltered, sitesSelected, updateSitesCounts);
  }

  async function initSitesOpener() {
    const { sites } = await getSiteCatalog();
    sitesCatalog = Array.isArray(sites) ? sites : [];
    console.log(`[HF] Loaded ${sitesCatalog.length} sites from catalog`);
    renderSitesFilters();
    applySitesFilters();

    ["sitesSearch", "sitesFollow", "sitesDaMin", "sitesDaMax", "sitesSpamMin", "sitesSpamMax"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = id === "sitesSearch" ? "input" : "change";
      el.addEventListener(evt, () => applySitesFilters());
    });

    // Select All Filtered
    document.getElementById("sitesSelectAll")?.addEventListener("click", () => {
      const maxSelect = 50;
      let added = 0;
      sitesFiltered.forEach((s) => {
        if (sitesSelected.size >= maxSelect) return;
        if (!sitesSelected.has(s.id)) {
          sitesSelected.add(s.id);
          added++;
        }
      });
      if (added > 0) {
        renderSitesTable();
        toast(`Selected ${added} sites`, "success");
      } else {
        toast("All filtered sites already selected", "info");
      }
    });

    // Clear All
    document.getElementById("sitesClearAll")?.addEventListener("click", () => {
      const count = sitesSelected.size;
      sitesSelected.clear();
      renderSitesTable();
      toast(`Cleared ${count} selections`, "info");
    });

    document.getElementById("sitesOpenSelected")?.addEventListener("click", () => {
      const selected = sitesCatalog.filter((s) => sitesSelected.has(s.id)).slice(0, 50);
      if (!selected.length) {
        toast("Pehle sites select karo", "warn");
        return;
      }
      selected.forEach((s) => {
        if (!s.url) return;
        try {
          chrome.tabs.create({ url: s.url });
        } catch {
          try {
            window.open(s.url, "_blank");
          } catch {}
        }
      });
      toast(`Opening ${selected.length} sites`, "success");
    });

    // Bulk URL opener
    const bulkBtn = document.getElementById("bulkUrlsOpen");
    const bulkInput = document.getElementById("bulkUrlsInput");
    bulkBtn?.addEventListener("click", () => {
      const raw = bulkInput?.value || "";
      const all = extractUrls(raw);
      const urls = all.slice(0, 50);
      const rest = all.slice(50);
      if (!urls.length) {
        toast("Koi valid URL nahi mila", "warn");
        return;
      }
      urls.forEach((u) => {
        try {
          chrome.tabs.create({ url: u });
        } catch {
          try {
            window.open(u, "_blank");
          } catch {}
        }
      });
      // Keep the remaining URLs in the box so the next click opens the next batch
      if (rest.length) bulkInput.value = rest.join("\n");
      toast(rest.length ? `Opening ${urls.length} URLs, ${rest.length} baaki: dobara click karo` : `Opening ${urls.length} URLs`, "success");
    });
  }

  /* --- Monthly Sites (data/monthly_sites.json) --- */
  let monthlyMonths = [];
  let monthlyFiltered = [];
  const monthlySelected = new Set();
  const monthlyTasks = new Set();

  const currentMonthSites = () =>
    monthlyMonths[Number(document.getElementById("monthlyMonth")?.value || 0)]?.sites || [];

  function updateMonthlyCounts() {
    const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
    set("monthlyCount", monthlyFiltered.length);
    set("monthlySelectedCount", monthlySelected.size);
    set("monthlyOpenCount", monthlySelected.size);
    const btn = document.getElementById("monthlyOpenSelected");
    if (btn) btn.disabled = monthlySelected.size === 0;
  }

  function renderMonthly() {
    const body = document.getElementById("monthlyTableBody");
    if (body) renderSiteCards(body, monthlyFiltered, monthlySelected, updateMonthlyCounts);
  }

  function applyMonthlyFilters() {
    const num = (id) => Number(document.getElementById(id)?.value || 0);
    const q = (document.getElementById("monthlySearch")?.value || "").trim().toLowerCase();
    const daMin = num("monthlyDaMin"), daMax = num("monthlyDaMax");
    const ssMin = num("monthlySpamMin"), ssMax = num("monthlySpamMax");
    monthlyFiltered = currentMonthSites().filter((s) =>
      (!q || s.name.includes(q)) &&
      (!monthlyTasks.size || s.tasks.some((t) => monthlyTasks.has(t))) &&
      s.da >= daMin && s.da <= daMax &&
      s.spamScore >= ssMin && s.spamScore <= ssMax
    );
    renderMonthly();
  }

  async function initMonthlySites() {
    const monthEl = document.getElementById("monthlyMonth");
    if (!monthEl) return;
    try {
      const data = await (await fetch(chrome.runtime.getURL("data/monthly_sites.json"))).json();
      monthlyMonths = data.months || [];
    } catch (err) {
      console.error("Monthly sites load failed:", err);
      toast("Monthly sites load nahi hui", "warn");
      return;
    }
    monthEl.replaceChildren(
      ...monthlyMonths.map((m, i) => new Option(`${m.name} (${m.sites.length} sites)`, String(i)))
    );

    setupMultiSelect({
      msId: "msMonthlyTask",
      btnId: "monthlyTaskMSBtn",
      valId: "monthlyTaskMSVal",
      searchId: "monthlyTaskSearch",
      itemsId: "monthlyTaskItems",
      clearId: "monthlyTaskClear",
      allId: "monthlyTaskAll",
      options: new Set(monthlyMonths.flatMap((m) => m.sites.flatMap((s) => s.tasks))),
      selectedSet: monthlyTasks,
      onChange: applyMonthlyFilters,
    });
    for (const [k, presets] of [["Da", "monthlyDaPresets"], ["Spam", "monthlySpamPresets"]]) {
      const minId = `monthly${k}Min`, maxId = `monthly${k}Max`;
      const sync = setupDualRange({
        minId, maxId, minValId: `${minId}Val`, maxValId: `${maxId}Val`, onChange: applyMonthlyFilters,
      });
      wirePresets(presets, (mn, mx) => {
        document.getElementById(minId).value = String(mn);
        document.getElementById(maxId).value = String(mx);
        sync();
      });
    }

    // Selection belongs to one month, so a month change starts fresh
    monthEl.addEventListener("change", () => {
      monthlySelected.clear();
      applyMonthlyFilters();
    });
    document.getElementById("monthlySearch")?.addEventListener("input", applyMonthlyFilters);

    document.getElementById("monthlySelectAll")?.addEventListener("click", () => {
      for (const s of monthlyFiltered) {
        if (monthlySelected.size >= 50) break;
        monthlySelected.add(s.id);
      }
      renderMonthly();
      toast(`${monthlySelected.size} sites selected (max 50)`, "info");
    });
    document.getElementById("monthlyClearAll")?.addEventListener("click", () => {
      monthlySelected.clear();
      renderMonthly();
    });
    document.getElementById("monthlyOpenSelected")?.addEventListener("click", () => {
      // One site can be listed under two tasks; open it once
      const urls = new Set(currentMonthSites().filter((s) => monthlySelected.has(s.id)).map((s) => s.url));
      urls.forEach((url) => chrome.tabs.create({ url, active: false }));
      toast(`Opening ${urls.size} sites`, "success");
    });
    applyMonthlyFilters();
  }

  /* --- Auto Run (the runner itself is in background.js) --- */
  const RUN_STATUS = {
    queued: ["Line mein", ""],
    opening: ["Khul raha hai / bhar raha hai", "da"],
    filled: ["Bhar diya: check karke Submit dabao", "task"],
    captcha: ["CAPTCHA: aap bharo, phir Submit", "spam"],
    nofill: ["Fields nahi mile: khud bharo", "spam"],
    closed: ["Tab band", ""],
    done: ["Done", "task"],
    skipped: ["Skip", ""],
    failed: ["Nahi khula", "spam"],
    stopped: ["Roka", ""],
  };
  const RUN_OPEN = new Set(["opening", "filled", "captcha", "nofill"]);
  let runnerSites = [];
  let runnerState = null;

  const sendBg = (msg) => new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (r) =>
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : r || { ok: false }));
  });

  // Mapping names look like "500px.com — Login"
  const siteKind = (name) => {
    const k = (String(name || "").split(" — ")[1] || "").toLowerCase();
    return /sign\s*up|register/.test(k) ? "Signup" : /log\s*in|sign\s*in/.test(k) ? "Login" : "Other";
  };

  async function runnerProcessed() {
    const { hfRunProcessed = [] } = await chrome.storage.local.get("hfRunProcessed");
    return new Set(hfRunProcessed);
  }

  function runnerFiltered() {
    const q = ($("#runnerSearch")?.value || "").trim().toLowerCase();
    const kind = $("#runnerKind")?.value || "";
    const cat = $("#runnerCategory")?.value || "";
    return runnerSites.filter((s) =>
      (!q || s.name.toLowerCase().includes(q) || s.url.includes(q)) &&
      (!kind || s.kind === kind) &&
      (!cat || s.category === cat));
  }

  async function updateRunnerCounts() {
    const done = await runnerProcessed();
    const list = runnerFiltered();
    $("#runnerAvailable").textContent = list.length;
    $("#runnerRemaining").textContent = list.filter((s) => !done.has(s.id)).length;
  }

  function renderRunner(run) {
    runnerState = run || null;
    const items = run?.items || [];
    const body = $("#runnerList");
    body.replaceChildren(...items.map((it) => {
      const [text, cls] = RUN_STATUS[it.status] || [it.status, ""];
      const card = document.createElement("div");
      card.className = "siteCard" + (it.status === "captcha" ? " selected" : "");
      const info = document.createElement("div");
      info.className = "siteCardInfo";
      const name = document.createElement("div");
      name.className = "siteCardName";
      name.textContent = it.name;
      const url = document.createElement("div");
      url.className = "siteCardUrl";
      url.textContent = it.url;
      const meta = document.createElement("div");
      meta.className = "siteCardMeta";
      const badge = document.createElement("span");
      badge.className = `siteCardBadge ${cls}`;
      badge.textContent = text;
      meta.append(badge);
      if (RUN_OPEN.has(it.status)) {
        for (const [act, label] of [["focus", "Tab kholo"], ["done", "Done"], ["skipped", "Skip"]]) {
          const b = document.createElement("button");
          b.className = "pillBtnSmall";
          b.dataset.act = act;
          b.dataset.id = it.id;
          b.textContent = label;
          meta.append(b);
        }
      }
      info.append(name, url, meta);
      card.append(info);
      return card;
    }));
    const count = (st) => items.filter((i) => st.includes(i.status)).length;
    $("#runnerSummary").textContent = items.length
      ? `${count(["queued"])} line mein | ${count([...RUN_OPEN])} khule (max ${run.parallel}) | ` +
        `${count(["captcha"])} CAPTCHA | ${count(["done", "closed", "skipped"])} khatam`
      : "Abhi koi batch nahi";
    $("#runnerStart").disabled = !!run?.active || !$("#runnerConsent").checked;
    $("#runnerStop").disabled = !run?.active;
  }

  async function initRunner() {
    const { sites } = await getSiteMappings();
    runnerSites = (Array.isArray(sites) ? sites : [])
      .filter((s) => s?.urlPattern && s.mappings && Object.keys(s.mappings).length)
      .map((s) => ({
        id: s.id || `${s.urlPattern}${s.pathPattern || ""}`,
        name: s.name || s.urlPattern,
        url: `https://${s.urlPattern}${s.pathPattern || "/"}`,
        kind: siteKind(s.name),
        category: s.category || "",
      }));
    $("#runnerCategory").append(
      ...[...new Set(runnerSites.map((s) => s.category).filter(Boolean))].sort().map((c) => new Option(c, c)));
    $("#runnerParallel").append(
      ...Array.from({ length: 10 }, (_, i) => new Option(String(i + 1), String(i + 1), i === 9, i === 9)));

    const consent = $("#runnerConsent");
    const { runnerConsent } = await chrome.storage.local.get("runnerConsent");
    consent.checked = !!runnerConsent;
    consent.addEventListener("change", async () => {
      await chrome.storage.local.set({ runnerConsent: consent.checked ? Date.now() : 0 });
      if (!consent.checked && runnerState?.active) {
        await sendBg({ action: "runnerStop" });
        toast("Permission hatayi: Auto Run ruk gaya", "warn");
      }
      renderRunner(runnerState);
    });

    ["runnerSearch", "runnerKind", "runnerCategory"].forEach((id) =>
      $("#" + id).addEventListener(id === "runnerSearch" ? "input" : "change", updateRunnerCounts));

    $("#runnerStart").addEventListener("click", async () => {
      if (!consent.checked) { toast("Pehle permission checkbox tick karo", "warn"); return; }
      const profile = await loadProfile();
      if (!profile) { toast("Pehle Autofill tab mein profile Save karo", "warn"); return; }
      const done = await runnerProcessed();
      const batch = runnerFiltered().filter((s) => !done.has(s.id)).slice(0, Number($("#runnerBatch").value));
      if (!batch.length) { toast("Is filter mein sab sites ho chuki hain. Reset progress karo.", "info"); return; }
      const r = await sendBg({ action: "runnerStart", parallel: $("#runnerParallel").value, items: batch });
      toast(r.ok ? `${batch.length} sites ka batch shuru` : r.error || "Start nahi hua", r.ok ? "success" : "warn");
    });
    $("#runnerStop").addEventListener("click", async () => {
      await sendBg({ action: "runnerStop" });
      toast("Ruk gaya. Khule tabs waise hi hain.", "info");
    });
    $("#runnerReset").addEventListener("click", async () => {
      await chrome.storage.local.remove("hfRunProcessed");
      toast("Progress reset: saari sites dobara aayengi", "info");
    });
    $("#runnerClear").addEventListener("click", async () => {
      const r = await sendBg({ action: "runnerClear" });
      if (!r.ok) toast(r.error || "Clear nahi hua", "warn");
    });
    $("#runnerList").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      if (b.dataset.act === "focus") sendBg({ action: "runnerFocus", id: b.dataset.id });
      else sendBg({ action: "runnerMark", id: b.dataset.id, status: b.dataset.act });
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "session" && changes.hfRun) renderRunner(changes.hfRun.newValue);
      if (area === "local" && changes.hfRunProcessed) updateRunnerCounts();
    });
    const { hfRun } = await chrome.storage.session.get("hfRun");
    renderRunner(hfRun);
    updateRunnerCounts();
  }

  /* --- Indexing: IndexNow for your own sites, a backlinks hub page, Google check --- */
  // IndexNow reaches Bing, Yandex, Naver, Seznam and Yep (not Google), and only for hosts
  // that serve the key file. Third-party backlink URLs can't be submitted directly.
  const INDEXNOW_API = "https://api.indexnow.org/indexnow";
  const INDEXNOW_STATUS = {
    200: "OK: submit ho gaya", 202: "Accepted: key check hone ke baad process hoga",
    400: "Bad request: URL format galat", 403: "Key file nahi mili ya key galat",
    422: "URLs is site ke nahi hain ya key location galat", 429: "Bahut zyada requests: baad mein try karo",
  };
  const cleanHost = (h) => String(h || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const urlHost = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };
  const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function downloadText(name, text, type = "text/plain") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function getIndexSites() {
    const { indexNowSites = [] } = await chrome.storage.local.get("indexNowSites");
    return indexNowSites;
  }
  const setIndexSites = (list) => chrome.storage.local.set({ indexNowSites: list });

  async function renderIndexSites() {
    const list = await getIndexSites();
    const body = $("#indexSites");
    body.replaceChildren(...list.map((s) => {
      const row = document.createElement("div");
      row.className = "siteCard";
      const info = document.createElement("div");
      info.className = "siteCardInfo";
      const name = document.createElement("div");
      name.className = "siteCardName";
      name.textContent = s.host;
      const keyUrl = document.createElement("div");
      keyUrl.className = "siteCardUrl";
      keyUrl.textContent = `https://${s.host}/${s.key}.txt`;
      const meta = document.createElement("div");
      meta.className = "siteCardMeta";
      for (const [act, label] of [["key", "Key file download"], ["verify", "Verify"], ["remove", "Remove"]]) {
        const b = document.createElement("button");
        b.className = "pillBtnSmall";
        b.dataset.act = act;
        b.dataset.host = s.host;
        b.textContent = label;
        meta.append(b);
      }
      info.append(name, keyUrl, meta);
      row.append(info);
      return row;
    }));
    $("#indexSitesEmpty").hidden = list.length > 0;
  }

  async function verifyKeyFile(site) {
    try {
      const r = await fetch(`https://${site.host}/${site.key}.txt`, { cache: "no-store" });
      return r.ok && (await r.text()).trim() === site.key;
    } catch { return false; }
  }

  async function submitIndexNow(urls) {
    const sites = new Map((await getIndexSites()).map((s) => [s.host, s]));
    const byHost = new Map();
    const skipped = [];
    for (const u of urls) {
      const host = urlHost(u);
      if (!sites.has(host)) { skipped.push(u); continue; }
      if (!byHost.has(host)) byHost.set(host, []);
      byHost.get(host).push(u);
    }
    const lines = [];
    for (const [host, list] of byHost) {
      const { key } = sites.get(host);
      for (let i = 0; i < list.length; i += 10000) {
        const urlList = list.slice(i, i + 10000);
        let msg;
        try {
          const r = await fetch(INDEXNOW_API, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({ host, key, keyLocation: `https://${host}/${key}.txt`, urlList }),
          });
          msg = `${r.status} ${INDEXNOW_STATUS[r.status] || ""}`;
        } catch (e) { msg = `Network error: ${e.message || e}`; }
        lines.push(`${host}: ${urlList.length} URLs → ${msg}`);
      }
    }
    if (skipped.length) {
      lines.push(`${skipped.length} URLs skip: yeh aapki add ki hui sites par nahi hain (IndexNow sirf apni site ke URLs leta hai)`);
    }
    return lines.join("\n") || "Koi URL nahi mila";
  }

  function buildHubPage(hubUrl, links) {
    const items = links.map((u) => `    <li><a href="${escHtml(u)}">${escHtml(u)}</a></li>`).join("\n");
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Profiles and mentions</title>
  <link rel="canonical" href="${escHtml(hubUrl)}">
</head>
<body>
  <h1>Profiles and mentions</h1>
  <ul>
${items}
  </ul>
</body>
</html>
`;
    const day = new Date().toISOString().slice(0, 10);
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${escHtml(hubUrl)}</loc><lastmod>${day}</lastmod></url>
</urlset>
`;
    return { html, sitemap };
  }

  let googleCheckOffset = 0;

  function initIndexing() {
    const backlinks = () => extractUrls($("#indexUrls")?.value || "");
    $("#indexUrls")?.addEventListener("input", () => {
      googleCheckOffset = 0;
      $("#indexUrlCount").textContent = backlinks().length;
    });

    $("#indexAddSite")?.addEventListener("click", async () => {
      const host = cleanHost($("#indexHost").value);
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) { toast("Sahi domain likho, jaise www.example.com", "warn"); return; }
      const list = await getIndexSites();
      if (list.some((s) => s.host === host)) { toast("Yeh site pehle se add hai", "info"); return; }
      const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
      await setIndexSites([...list, { host, key }]);
      $("#indexHost").value = "";
      downloadText(`${key}.txt`, key);
      renderIndexSites();
      toast("Key file download hui: ise site ke root par upload karo, phir Verify", "success");
    });

    $("#indexSites")?.addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      const list = await getIndexSites();
      const site = list.find((s) => s.host === b.dataset.host);
      if (!site) return;
      if (b.dataset.act === "key") downloadText(`${site.key}.txt`, site.key);
      if (b.dataset.act === "verify") {
        const ok = await verifyKeyFile(site);
        toast(ok ? `${site.host}: key file mil gayi` : `${site.host}: https://${site.host}/${site.key}.txt nahi mili`, ok ? "success" : "warn");
      }
      if (b.dataset.act === "remove") {
        await setIndexSites(list.filter((s) => s !== site));
        renderIndexSites();
      }
    });

    $("#indexSubmit")?.addEventListener("click", async () => {
      const urls = backlinks();
      if (!urls.length) { toast("Pehle URLs paste karo", "warn"); return; }
      $("#indexResult").textContent = "Bhej raha hai...";
      $("#indexResult").textContent = await submitIndexNow(urls);
    });

    $("#indexHubBuild")?.addEventListener("click", () => {
      const hubUrl = $("#indexHubUrl").value.trim();
      if (!/^https?:\/\/[^/]+\/\S*$/.test(hubUrl)) { toast("Hub page ka poora URL likho, jaise https://example.com/mentions.html", "warn"); return; }
      const links = backlinks().filter((u) => u !== hubUrl);
      if (!links.length) { toast("Pehle backlink URLs paste karo", "warn"); return; }
      const { html, sitemap } = buildHubPage(hubUrl, links);
      const file = new URL(hubUrl).pathname.split("/").pop() || "index.html";
      downloadText(file.includes(".") ? file : `${file}.html`, html, "text/html");
      downloadText("mentions-sitemap.xml", sitemap, "application/xml");
      toast(`${links.length} links ka hub page aur sitemap download hua`, "success");
    });

    // Opens Google searches for a human to read; nothing is scraped
    $("#indexGoogleCheck")?.addEventListener("click", () => {
      const urls = backlinks();
      if (!urls.length) { toast("Pehle URLs paste karo", "warn"); return; }
      if (googleCheckOffset >= urls.length) {
        googleCheckOffset = 0;
        toast("Saare URLs khul chuke. Dobara click karne par shuru se khulenge.", "info");
        return;
      }
      const batch = urls.slice(googleCheckOffset, googleCheckOffset + 10);
      batch.forEach((u) => chrome.tabs.create({
        url: `https://www.google.com/search?q=${encodeURIComponent("site:" + u.replace(/^https?:\/\//, ""))}`,
        active: false,
      }));
      googleCheckOffset += batch.length;
      toast(`Google check: ${googleCheckOffset}/${urls.length} khule. Agle 10 ke liye dobara click karo.`, "info");
    });

    renderIndexSites();
  }

  function extractUrls(text) {
    if (!text) return [];
    const out = [];
    const seen = new Set();
    const re = /\bhttps?:\/\/[^\s"'<>]+/gi;
    let m;
    while ((m = re.exec(text))) {
      let url = m[0];
      // Trim trailing punctuation common in text
      url = url.replace(/[),.;!]+$/g, "");
      if (!seen.has(url)) {
        seen.add(url);
        out.push(url);
      }
    }
    return out;
  }

  /* --- Generate mapping from form HTML --- */
  const ROLE_HINTS = [
    { role: "email2", rx: /confirm\s*email|email\s*confirm|re[- ]?enter\s*email/i },
    { role: "password2", rx: /confirm\s*pass|pass\s*confirm|re[- ]?type\s*pass|password\s*confirm/i },
    { role: "password", rx: /^(password|passwd|pwd|pass)$/i },
    { role: "email", rx: /email|e[- ]?mail|mail\s*address/i },
    { role: "busEmail", rx: /business\s*email|work\s*email|office\s*email/i },
    { role: "firstname", rx: /first\s*name|fname|given\s*name|firstname/i },
    { role: "lastname", rx: /last\s*name|lname|surname|lastname/i },
    { role: "fullname", rx: /full\s*name|display\s*name|fullname|your\s*name\b/i },
    { role: "username", rx: /user\s*name|username|login\s*id|user\s*id|userid|user[-_]?name|username_email|email\s*or\s*user/i },
    { role: "phone", rx: /phone|mobile|tel|whatsapp|contact\s*no/i },
    { role: "address", rx: /address|street|addr/i },
    { role: "city", rx: /city|town/i },
    { role: "state", rx: /state|province|region/i },
    { role: "postcode", rx: /post\s*code|postal|zip|pincode|pin\s*code/i },
    { role: "country", rx: /country/i },
    { role: "location", rx: /location|area|place/i },
    { role: "website", rx: /website|url|homepage|site\s*url/i },
    { role: "facebook", rx: /facebook|fb\s*url/i },
    { role: "instagram", rx: /instagram|insta/i },
    { role: "twitter", rx: /twitter|x\s*\.com/i },
    { role: "linkedin", rx: /linkedin|linked\s*in/i },
    { role: "youtube", rx: /youtube|yt\s*channel/i },
    { role: "title", rx: /title|headline|job\s*title/i },
    { role: "company", rx: /company|business|organization|org\s*name/i },
    { role: "category", rx: /category|cat\b/i },
    { role: "subcategory", rx: /sub\s*categ|subcat/i },
    { role: "description", rx: /description|about|bio|summary|intro/i },
  ];

  function inferRole(name, id, placeholder, type, aria) {
    const t = (type || "").toLowerCase();
    if (t === "password") {
      if (/confirm|retype|re[- ]?enter|password2/i.test([name, id, placeholder].join(" "))) return "password2";
      return "password";
    }
    const combined = [name, id, placeholder, aria].filter(Boolean).join(" ").toLowerCase();
    for (const { role, rx } of ROLE_HINTS) {
      if (rx.test(combined)) return role;
    }
    return null;
  }

  function buildSelector(el) {
    const tag = (el.tagName || "").toLowerCase();
    const id = (el.id || "").trim();
    const name = (el.name || "").trim();
    if (id && /^[a-zA-Z][\w-]*$/.test(id)) return "#" + id;
    if (name) {
      const escaped = name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      return `${tag}[name="${escaped}"]`;
    }
    return null;
  }

  function generateMappingFromHtml(html, formSelector) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const root = formSelector ? doc.querySelector(formSelector) : doc.body;
    if (!root) return { mappings: {}, formSelector: formSelector || null, error: "formSelector not found or no body" };
    const els = root.querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]):not([type=file]), textarea, select");
    const mappings = {};
    const used = new Set();
    els.forEach((el) => {
      const sel = buildSelector(el);
      if (!sel) return;
      const role = inferRole(el.getAttribute("name"), el.id, el.getAttribute("placeholder"), el.getAttribute("type"), el.getAttribute("aria-label"));
      if (!role || used.has(role)) return;
      used.add(role);
      mappings[role] = sel;
    });
    return { mappings, formSelector: formSelector || null };
  }

  $("#htmlToMappingBtn")?.addEventListener("click", () => {
    const html = $("#htmlToMappingInput")?.value?.trim();
    if (!html) { toast("Form HTML paste karo", "warn"); return; }
    const formSel = $("#htmlToMappingFormSel")?.value?.trim() || null;
    const { mappings, formSelector, error } = generateMappingFromHtml(html, formSel || undefined);
    if (error) { $("#htmlToMappingOutput").value = JSON.stringify({ error }, null, 2); toast(error, "warn"); return; }
    const entry = {
      id: "my-site-id",
      name: "My Site — Login/Signup",
      urlPattern: "example.com",
      pathPattern: "",
      category: "Article Submission",
      spamScore: 5,
      mappings,
    };
    if (formSelector) entry.formSelector = formSelector;
    $("#htmlToMappingOutput").value = JSON.stringify(entry, null, 2);
    $("#htmlToMappingOutput").removeAttribute("readonly");
    toast(`Generated ${Object.keys(mappings).length} mappings`, "success");
  });

  $("#htmlToMappingCopy")?.addEventListener("click", () => {
    const v = $("#htmlToMappingOutput")?.value?.trim();
    if (!v) { toast("Pehle Generate karo", "warn"); return; }
    navigator.clipboard.writeText(v).then(() => toast("Copied", "success")).catch(() => toast("Copy failed", "warn"));  
  });

  /* -------------------- BUTTONS -------------------- */
  $("#saveProfile")?.addEventListener("click", async () => {
    const profile = getUI();
    await saveProfile(profile);
    toast("Profile saved", "success");
  });

  $("#applyProfileOnTab")?.addEventListener("click", async () => {
    let p = await loadProfile();
    if (!p) p = getUI();
    await saveProfile(p);
    hardFill(p);
    toast("Hard Fill triggered", "success");
  });

  $("#clearAllNav")?.addEventListener("click", async () => {
    clearUI();
    importedProfiles = [];
    renderImportRows();
    await clearStore();
    toast("Cleared", "info");
  });

  /* -------------------- INIT -------------------- */
  (async function init() {
    const [saved, enabled] = await Promise.all([loadProfile(), loadEnabled()]);
    if (saved) setUI(saved);
    renderToggleUI(enabled);
    refreshSiteMappingsCount();
    setActiveTab("fill");
    initIndexing();
    await Promise.all([initSitesOpener(), initMonthlySites(), initRunner()]);
  })();
})();
