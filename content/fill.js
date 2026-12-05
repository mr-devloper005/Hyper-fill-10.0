/* content/fill.js — HyperFill v10.0
 * Focus: "no unnecessary username filling"
 * - Username requires DIRECT tokens (label/name/id/fcn/rfcn/data-*)
 * - Container "around" text is ignored for username decision
 * - Hard guards for common non-username fields (name, resumeHeadLine, keyskills, city, captcha, etc.)
 * - Keeps rich editor support + autorun + storage-safe flow
 */

(() => {
  if (window.__HF_v714_installed) return;
  window.__HF_v714_installed = true;

  const DEBUG = false; // true karo to har field ka decision console me dikhega
  const log = (...a) => { try { console.debug("[HF]", ...a); } catch {} };
  const warn = (...a) => { try { console.warn("[HF]", ...a); } catch {} };

  const T_AUTO = 10, T_FORCE = 8, GAP_MIN = 2;
  const PENALTY_SOCIAL = 18, PENALTY_PRICE = 10, PENALTY_ADDR2ZIP = 12, PENALTY_TITLENAME = 10;
  const BLOCK_HOSTS = [/(^|\.)google\.com$/i, /(^|\.)accounts\.google\.com$/i];

  const isVisible = (el) => {
    try {
      if (!el || el.disabled || el.hidden || el.readOnly) return false;
      const s = window.getComputedStyle ? getComputedStyle(el) : null;
      if (s && (s.display === "none" || s.visibility === "hidden" || s.opacity === "0")) return false;
      const r = el.getBoundingClientRect?.();
      if (r && (r.width <= 1 || r.height <= 1)) return false;
      const st = (el.getAttribute("style") || "").toLowerCase();
      if (st.includes("left:-5000px") || st.includes("max-width:1px")) return false;
      return true;
    } catch { return false; }
  };

  const alreadyFilled = (el) => {
    try {
      if (el.isContentEditable) return !!el.innerText?.trim();
      const v = el.value;
      return v !== undefined && v !== null && String(v).trim().length > 0;
    } catch { return false; }
  };

  // Fields the user typed in. Our own dispatched events are untrusted, so they don't count.
  const userEdited = new WeakSet();
  document.addEventListener("input", (e) => {
    if (e.isTrusted && !selfEditing && e.target) userEdited.add(e.target);
  }, true);
  let selfEditing = false; // execCommand fires trusted input events

  // Auto runs fill an editor once, and only while it is empty. Hard Fill (force) may replace.
  const canFillEditor = (ed, force) =>
    force || !(userEdited.has(ed) || ed.dataset?.rowfiller === "filled" || (ed.innerText || "").trim());

  // execCommand writes at the caret, so move the caret into el first and give focus back after.
  function insertIntoEditable(el, v) {
    const prev = document.activeElement;
    selfEditing = true;
    try {
      el.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!document.execCommand("insertText", false, v)) el.innerText = v;
    } catch { el.innerText = v; }
    finally {
      selfEditing = false;
      if (prev && prev !== el && prev !== document.body) { try { prev.focus({ preventScroll: true }); } catch {} }
    }
    el.dataset.rowfiller = "filled";
  }

  function setNativeValue(el, value) {
    try {
      const p = Object.getPrototypeOf(el);
      const d = Object.getOwnPropertyDescriptor(p, "value");
      if (d && d.set) d.set.call(el, value);
      else el.value = value;
    } catch { try { el.value = value; } catch {} }
    try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
    try { el.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
  }

  const HOST = location.hostname || "";
  const isBlockedHost = () => BLOCK_HOSTS.some((rx) => rx.test(HOST));
  if (isBlockedHost()) { DEBUG && log("blocked host → skip HyperFill on", HOST); return; }

  const isExtAlive = () =>
    typeof chrome !== "undefined" && !!chrome.runtime && !!chrome.runtime.id && !!chrome.storage?.local;

  const safeGet = (keys) => new Promise((resolve) => {
    if (!isExtAlive()) { resolve({}); return; }
    try {
      chrome.storage.local.get(keys, (res) => {
        if (!isExtAlive() || chrome.runtime.lastError) {
          if (chrome.runtime?.lastError) warn("storage.get lastError:", chrome.runtime.lastError.message);
          resolve({}); return;
        }
        resolve(res || {});
      });
    } catch (e) { warn("safeGet caught:", e?.message || e); resolve({}); }
  });

  // --- validators ---
  const rxEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const looksLikeEmail = (v) => !!v && rxEmail.test(String(v).trim());
  const looksLikePhone = (v) => !!v && (String(v).match(/\d/g) || []).length >= 10;
  const looksLikeURL   = (v) => !!v && (/^https?:\/\//i.test(v) || /\.[a-z]{2,}$/i.test(v));
  const looksLikeUser  = (v) => !!v && !v.includes("@") && !/\s/.test(v) && /^[A-Za-z0-9._-]{3,}$/.test(v);
  const getText = (n) => (n?.textContent || "").trim();

  // --- DOM context helpers ---
  const CONTAINER_SEL =
    [
      ".form-group", ".form_row", ".form-fieldset", ".field", ".input-box", ".controls", ".input-wrapper",
      ".field_wrap__Gv92k", ".register_main", ".register_item", ".register_title",
      ".tw-style", "[data-testid='tailwind-wrapper']", ".sc-bYHUQc"
    ].join(", ");

  const TITLEISH_SEL =
    ":scope > label, :scope > .register_title, :scope > .field_label, :scope > .control-label, :scope > .title, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > span, :scope > p, :scope > div";

  function findScopedLabelText(el) {
    try {
      const id = el.id;
      if (id) {
        const cont = el.closest(CONTAINER_SEL) || el.parentElement;
        if (cont) {
          const within = cont.querySelector(`label[for="${CSS.escape(id)}"]`);
          if (within?.innerText) return within.innerText.trim();
        }
        const global = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (global?.innerText) return global.innerText.trim();
      }
    } catch {}
    return "";
  }

  function extractLabelText(el) {
    try {
      let txt = findScopedLabelText(el);
      if (txt) return txt;

      for (let p = el.parentElement, i = 0; p && i < 6; p = p.parentElement, i++) {
        if (p.tagName === "LABEL") return p.innerText.trim();
      }

      const prev = el.previousElementSibling;
      if (prev && /^(LABEL|DIV|SPAN|P|H[1-6])$/.test(prev.tagName)) {
        const t = getText(prev);
        if (t) return t;
      }
      const next = el.nextElementSibling;
      if (next && /label|field_label/i.test(next.className || "") && next.innerText) {
        return next.innerText.trim();
      }

      const cont = el.closest(CONTAINER_SEL);
      if (cont) {
        const blocks = cont.querySelectorAll(TITLEISH_SEL);
        for (const b of blocks) {
          const t = (b.innerText || "").trim();
          if (t && t.length <= 160 && !/^\s*$/.test(t)) return t;
        }
        const holder = el.closest(".register_item");
        if (holder?.previousElementSibling?.classList.contains("register_title")) {
          const t = holder.previousElementSibling.innerText?.trim();
          if (t) return t;
        }
      }

      const refId = el.getAttribute?.("aria-labelledby");
      if (refId) {
        const ref = document.getElementById(refId);
        if (ref?.innerText) return ref.innerText.trim();
      }
      if (el.title) return el.title.trim();
      return "";
    } catch { return ""; }
  }

  function ctx(el) {
    const label = (extractLabelText(el) || "").toLowerCase();
    const name = (el.name || "").toLowerCase();
    const id = (el.id || "").toLowerCase();
    const ph = (el.placeholder || "").toLowerCase();
    const aria = (el.getAttribute?.("aria-label") || "").toLowerCase();
    const title = (el.getAttribute?.("title") || "").toLowerCase();
    const dvvas = (el.getAttribute?.("data-vv-as") || "").toLowerCase();
    const datalabel = (el.getAttribute?.("data-label") || "").toLowerCase();
    const fcn = (el.getAttribute?.("formcontrolname") || "").toLowerCase();
    const rfcn = (el.getAttribute?.("ng-reflect-form-control-name") || "").toLowerCase();
    const datatest = (el.getAttribute?.("data-test") || "").toLowerCase();
    const datatestid = (el.getAttribute?.("data-testid") || "").toLowerCase();
    const dataname = (el.getAttribute?.("data-name") || "").toLowerCase();
    const ac = (el.getAttribute?.("autocomplete") || "").toLowerCase();
    const im = (el.getAttribute?.("inputmode") || "").toLowerCase();
    let around = "";
    let wrapperName = "";
    try {
      const holder = el.closest(CONTAINER_SEL) || el.parentElement;
      if (holder) {
        const collectFrom = new Set([holder, holder.previousElementSibling, holder.parentElement].filter(Boolean));
        for (const node of collectFrom) {
          const blocks = node.querySelectorAll(TITLEISH_SEL);
          for (const b of blocks) {
            const t = (b.innerText || "").trim();
            if (t && t.length < 160) around += " " + t.toLowerCase();
          }
        }
        wrapperName = (holder.getAttribute?.("name") || "").toLowerCase();
      }
    } catch {}
    const cls = (el.className || "").toLowerCase();
    const combinedArr = [label, name, id, ph, aria, title, dvvas, datalabel, fcn, rfcn, datatest, datatestid, dataname, ac, im, around, cls, wrapperName].filter(Boolean);
    return {
      label, name, id, ph, aria, title, dvvas, datalabel, fcn, rfcn,
      datatest, datatestid, dataname, ac, im,
      around, cls, wrapperName, combined: combinedArr.join(" ")
    };
  }

  // --- patterns ---
  const POS = {
    firstname: [/\bfirst(?:[_\s-]?name)?\b/i, /\bgiven\b/i, /\bfname\b/i, /\byour\b/i],
    lastname:  [/\blast(?:[_\s-]?name)?\b/i,  /\bsurname\b/i, /\blname\b/i],
    fullname:  [/^name$|\bfull[_\s-]?name\b|\bdisplay[_\s-]?name\b|\breal[_\s-]?name\b|\bcompany[_\s-]?name\b/i],
    username:  [/\busername\b|\buser[_\s-]?name\b|\blogin\b|\buserid\b|\buser_login\b|\buname\b|\buser\s*id\b/i],
    email:     [/\bemail\b|\be-?mail\b|\bmail\b|\byouremail\b|\byour[_\s-]?email\b/i],
    email2:    [/\bconfirm(?:\s*e-?mail|\s*email)?\b|\bre-?type\s*email\b|\bre-?enter\s*email\b|\brepeat\s*email\b/i],
    busEmail:  [/\b(?:business|work|company|office)[\s_-]*email\b/i],
    password:  [/^password$|pass(?:word)?|pwd/i],
    password2: [/\bconfirm(?:\s*password)?\b|\bre-?type\b|\bre-?enter\b|\brepeat\b|\bpassword\s*again\b/i],
    otp:       [/\bverification\s*code\b|\bverify\s*code\b|\bone[-\s]?time\b|\b2fa\b|\bmfa\b|\botp\b/i],
    phone:     [/\bphone\b|\bmobile\b|\btel\b|\bcontact\b|\bwhatsapp\b/i],
    address:   [/\baddress\b|\bstreet\b|\baddr\b|\broad\b|\bhouse\b|\barea\b/i],
    city:      [/\bcity\b|\btown\b/i],
    state:     [/\bstate\b|\bprovince\b|\bregion\b/i],
    postcode:  [/\bzip\b|\bpostal\b|\bpostcode\b|\bpin\b|\bzipcode\b|\bpost[_\s-]?code\b/i],
    country:   [/\bcountry\b/i],
    location:  [/\blocation\b|\bplace\b|\barea\b/i],
    website:   [/\bwebsite\b|\bweb[_\s-]?url\b|\bhomepage\b|\bsite\b|\burl\b|\bportfolio\b/i],
    title:     [/\btitle\b|\bheadline\b|\bresume[_\s-]?headline\b|\blisting\b/i],
    company:   [/\bcompany\b|\borganization\b|\borg\b|\bbusiness\b|\bfirma\b/i],
    category:  [/\bcategory\b|\bcat\b|\bselect[_\s-]?category\b|\bjob[_\s-]?category\b/i],
    subcategory:[/\bsub[_\s-]?category\b|\bsubcat\b|\bselect[_\s-]?subcategory\b|\bjob[_\s-]?subcategory\b/i],
    description:[/\bdescription\b|\babout\b|\bbio\b|\bsummary\b|\bdescriptions\b|\bprofile\b|\bintro\b|\bstory\b|\bbackground\b|\binterests\b/i],
    facebook:  [/\bfacebook\b|\bfb\.com\b|\bfacebook\.com\b/i],
    instagram: [/\binstagram\b|\binsta\b|\binstagram\.com\b/i],
    twitter:   [/\btwitter\b|\bx\.com\b|\btwitter\.com\b/i],
    linkedin:  [/\blinked ?in\b|\blinkedin\.com\b/i],
    youtube:   [/\byoutube\b|\byoutu\.be\b|\byoutube\.com\b/i],
  };

  const NEG = {
    social: [/\bfacebook\b|\binstagram\b|\btwitter\b|\bx\.com\b|\byoutube\b|\btiktok\b|\blinkedin\b/i],
    price:  [/\bprice\b|\bamount\b|\brate\b|\bfee\b|\bcost\b|\bbudget\b/i],
    post:   [/\bpost\s?code\b|\bpostal\b|\bzip\b/i],
    addressLine2: [/\baddress\s*line\s*2\b/i, /\baddress\s*line\s*3\b/i, /\baddress\s*2\b/i, /\baddr2\b/i, /\baddress2\b/i, /\bapt\b/i, /\bsuite\b/i, /\bunit\b/i],
  };

  const ROLE_LIST = [
    "email","email2","busEmail","password","password2","otp","fullname","firstname","lastname","username",
    "phone","address","city","state","postcode","country","location","website",
    "facebook","instagram","twitter","linkedin","youtube","title","company","category","subcategory","description",
  ];

  // exact hints for direct mapping
  const EXACT_HINTS = {
    email: "email", mail: "email", "e-mail": "email", user_email: "email",
    username: "username", user: "username", login: "username", userid: "username",
    name: "fullname", full_name: "fullname", fullname: "fullname",
    bio: "description", about: "description", url: "website", website: "website", portfolio: "website",
    s_email: "email", s_name: "fullname", s_password: "password", s_password2: "password",
    usernamer: "username", namer: "fullname", emailr: "email",
    user_login: "username", uname: "username", user_name: "username",
    contactcompany: "company", contact_company: "company", companyname: "company",
    firstname: "firstname", lastname: "lastname", username_fcn: "username", phonenumber: "phone",
    emailaddress: "email", password: "password", confirmpassword: "password2",
    email_confirm: "email2", confirmemail: "email2", emailconfirm: "email2", regdataemailconfirm: "email2", emailconfirmation: "email2",
    facebook: "facebook", instagram: "instagram", twitter: "twitter", x: "twitter", linkedin: "linkedin", youtube: "youtube",
    reg_username: "username", reg_email: "email", reg_password: "password", reg_password_confirm: "password2",
    company_email: "busEmail", company_phone: "phone", company_website: "website",
    "name-input": "fullname", "website-input": "website", "username-input": "username",
    "login.emailinput": "busEmail",
    category: "category", subcategory: "subcategory", job_category: "category", job_subcategory: "subcategory"
  };

  // --- hard block-list for non-username fields ---
  const NOT_USERNAME_NAMES = new Set([
    "name","fullname","full_name","displayname","display_name",
    "resumeheadline","resume_headline","resumeheadlineinput","headline",
    "keyskills","skills","city","txtinput","captcha","docname",
    "resumecode","resumeext","actionval","userprivacy","country","state",
    "expinyears","expinmonths"
  ]);

  function isExplicitNonUsername(parts) {
    const normalize = (s) => (s || "").toLowerCase().replace(/\W+/g,'');
    const n = normalize(parts.name);
    const i = normalize(parts.id);
    const lbl = parts.label || "";
    const ph = parts.ph || "";
    const labelIsPlainName = /\bname\b/i.test(lbl) && !/\buser\s*name|username|login|user[_-]?id\b/i.test(lbl);
    const genericNameField = n === "name" || i === "name";
    const blocked = NOT_USERNAME_NAMES.has(n) || NOT_USERNAME_NAMES.has(i);
    const phLooksLikeName = /\benter\s+your\s+name\b/i.test(ph) || /^name[:\s]*$/i.test(lbl);
    return labelIsPlainName || genericNameField || blocked || phLooksLikeName;
  }

  function isPacField(el) {
    const id = (el.id || "").toLowerCase();
    const cls = (el.className || "").toLowerCase();
    const ph = (el.placeholder || "").toLowerCase();
    return (
      id === "pac-input" ||
      cls.includes("pac-target-input") ||
      cls.includes("google-writen-location") ||
      /enter a location|search location|start typing address/i.test(ph)
    );
  }

  function exactHintBoost(parts, role) {
    let bonus = 0; const reasons = [];
    const { name: n, id: i, wrapperName: w, fcn: f, rfcn: rf, datatest: dt, datatestid: dti, dataname: dn, ph } = parts;
    const add = (cond, amt, why) => { if (cond) { bonus += amt; reasons.push(`+${amt} ${why}`); } };
    const anyEqual = (x) => EXACT_HINTS[x] === role;

    if (anyEqual(n))  add(true, 26, `exact-hint name="${n}"`);
    if (anyEqual(i))  add(true, 26, `exact-hint id="${i}"`);
    if (anyEqual(w))  add(true, 26, `exact-hint wrapper="${w}"`);
    if (anyEqual(f))  add(true, 26, `exact-hint fcn="${f}"`);
    if (anyEqual(rf)) add(true, 18, `exact-hint rfcn="${rf}"`);
    if (anyEqual(dt)) add(true, 28, `exact-hint data-test="${dt}"`);
    if (anyEqual(dti))add(true, 28, `exact-hint data-testid="${dti}"`);
    if (anyEqual(dn)) add(true, 20, `exact-hint data-name="${dn}"`);
    if (role === "email") add(ph.includes("email") || f === "emailaddress", 10, "email-ish");
    if (role === "email2") add(/confirm|re[-\s]?type|re[-\s]?enter|repeat/.test(parts.label) || /email_confirm|confirmemail|emailconfirm/.test(n + i + f + rf), 20, "confirm-email");
    if (role === "username") add(ph.includes("username") || f === "username" || rf === "username", 12, "username-ish");
    if (role === "phone") add(f === "phonenumber", 14, "fcn=phoneNumber");
    if (role === "password2") add(/confirm|re[-\s]?type|re[-\s]?enter/.test(parts.label) || f === "confirmpassword", 18, "confirm-ish");
    if (role === "company") add(/company/.test(parts.label), 16, "label company");
    if (role === "category" || role === "subcategory" || role === "title") add(/category|subcategory|title|headline/.test(parts.label + " " + parts.around), 16, "cats-ish");
    if (role === "otp") {
      const otpish = parts.ac.includes("one-time-code") || POS.otp.some(rx => rx.test(parts.label + " " + parts.ph + " " + parts.around + " " + parts.name + " " + parts.id));
      if (otpish) add(true, 40, "otp-ish");
    }
    return { bonus, reasons };
  }

  // username signals — NO container/around usage
  function usernameSignalsUltra(parts, el) {
    let n = 0;
    const rx = /\b(username|user[_\s-]?name|login|user\s*id|userid|user_login|uname)\b/i;
    if (rx.test(parts.label)) n += 3;
    if (rx.test(parts.name)) n += 3;
    if (rx.test(parts.id)) n += 2;
    if (rx.test(parts.ph)) n += 1;
    if (rx.test(parts.wrapperName)) n += 1;
    if (rx.test(parts.fcn) || rx.test(parts.rfcn)) n += 2;
    if (rx.test(parts.datatest) || rx.test(parts.datatestid) || rx.test(parts.dataname)) n += 2;
    if ((el.getAttribute?.("autocomplete") || "").toLowerCase().includes("username")) n += 2;
    return n;
  }

  function scoreRole(parts, role, posList) {
    let s = 0; const reasons = [];
    const add = (hit, w, where, rx) => { if (hit) { s += w; reasons.push(`+${w} ${where} ~ ${rx}`); } };
    for (const rx of posList) {
      add(rx.test(parts.label), 10, "label", rx);
      add(rx.test(parts.name), 7, "name", rx);
      add(rx.test(parts.id), 7, "id", rx);
      add(rx.test(parts.aria), 5, "aria", rx);
      add(rx.test(parts.dvvas), 5, "data-vv-as", rx);
      add(rx.test(parts.ph), 4, "ph", rx);
      add(rx.test(parts.title), 2, "title", rx);
      // NOTE: we still collect around for other roles, but tryFill blocks username unless direct signals exist
      add(rx.test(parts.around), 6, "around", rx);
      add(rx.test(parts.cls), 1, "class", rx);
      add(rx.test(parts.wrapperName), 6, "wrapperName", rx);
      add(rx.test(parts.fcn) || rx.test(parts.rfcn), 10, "fcn", rx);
      add(rx.test(parts.datatest), 9, "data-test", rx);
      add(rx.test(parts.datatestid), 9, "data-testid", rx);
      add(rx.test(parts.dataname), 6, "data-name", rx);
    }
    const ex = exactHintBoost(parts, role); s += ex.bonus; reasons.push(...ex.reasons);

    if (parts.label === "name") {
      if (role === "fullname") { s += 4; reasons.push("+4 fullname (label=name)"); }
      else if (role === "firstname" || role === "lastname") { s -= 4; reasons.push("-4 split-name discouraged"); }
    }

    const penalize = (hit, amt, why) => { if (hit) { s -= amt; reasons.push(`-${amt} ${why}`); } };
    if (role === "username") {
      penalize(NEG.social.some((rx) => rx.test(parts.combined)), PENALTY_SOCIAL, "social context");
      // Do NOT penalize for "email" nearby here; handled in tryFill with direct-signal rule
    }
    if (role === "phone") penalize(NEG.price.some((rx) => rx.test(parts.combined)), PENALTY_PRICE, "price context");
    if (role === "address") penalize(NEG.post.concat(NEG.addressLine2).some((rx) => rx.test(parts.combined)), PENALTY_ADDR2ZIP, "postcode/addr2 context");
    if (role === "website") penalize(NEG.social.some((rx) => rx.test(parts.combined)), PENALTY_SOCIAL, "social context");
    if (role === "title" && /^name$/.test(parts.label)) penalize(true, PENALTY_TITLENAME, "avoid title when label=name");
    return { role, score: s, reasons };
  }

  function detectRoleAndScore(el) {
    const parts = ctx(el);
    if (isPacField(el))
      return { role: "address", score: 99, all: [{ role: "address", score: 99, reasons: ["PAC/Places field"] }], parts };
    if (!isVisible(el)) return { role: null, score: 0, all: [], parts };

    const type = (el.type || "").toLowerCase();
    const own = [parts.name, parts.id, parts.fcn, parts.rfcn, parts.label, parts.datatest, parts.datatestid].join(" ");
    const isPassish = /(pass(?:word)?|pwd)/i.test(own);
    const isConfirmish = /(confirm|re[-\s]?type|re[-\s]?enter|password2)/i.test(own);
    const otpTokens = POS.otp.some(rx => rx.test(parts.label + " " + parts.ph + " " + parts.around + " " + parts.name + " " + parts.id))
      || parts.ac.includes("one-time-code");
    if (otpTokens) {
      const s = 90;
      return { role: "otp", score: s, all: [{ role: "otp", score: s, reasons: ["otp/verification detected"] }], parts };
    }
    if (type === "password" || (isPassish && !otpTokens)) {
      const role = isConfirmish ? "password2" : "password";
      return { role, score: 100, all: [{ role, score: 100, reasons: ["password-type/own-passish"] }], parts };
    }

    const candidates = [];
    const push = (role, list) => candidates.push(scoreRole(parts, role, list));
    push("firstname", POS.firstname);
    push("lastname", POS.lastname);
    push("fullname", POS.fullname);
    push("username", POS.username);
    push("busEmail", POS.busEmail);
    push("email", POS.email);
    push("email2", POS.email2);
    push("password", POS.password);
    push("password2", POS.password2);
    push("otp", POS.otp);
    push("phone", POS.phone);
    push("address", POS.address);
    push("city", POS.city);
    push("state", POS.state);
    push("postcode", POS.postcode);
    push("country", POS.country);
    push("location", POS.location);
    push("website", POS.website);
    push("facebook", POS.facebook);
    push("instagram", POS.instagram);
    push("twitter", POS.twitter);
    push("linkedin", POS.linkedin);
    push("youtube", POS.youtube);
    push("title", POS.title);
    push("company", POS.company);
    push("category", POS.category);
    push("subcategory", POS.subcategory);
    push("description", POS.description);

    if (type === "email") {
      const e = candidates.find(c => c.role === "email");
      if (e) e.score += 14;
    }

    // boost username by direct signals (not around)
    const uItem = candidates.find(c => c.role === "username");
    if (uItem) {
      const sig = usernameSignalsUltra(parts, el);
      uItem.score += sig * 10;
      uItem.reasons.push(`+${sig * 10} uname-signals-direct`);
    }

    candidates.sort((a, b) => b.score - a.score || ROLE_LIST.indexOf(a.role) - ROLE_LIST.indexOf(b.role));

    const best = candidates[0], second = candidates[1];
    if (second && best.score - second.score < GAP_MIN) return { role: null, score: 0, all: candidates, parts };

    // require minimal direct signals if username wins
    if (best.role === "username") {
      const sig = usernameSignalsUltra(parts, el);
      const explicit =
        EXACT_HINTS[parts.name] === "username" ||
        EXACT_HINTS[parts.id] === "username" ||
        EXACT_HINTS[parts.wrapperName] === "username" ||
        EXACT_HINTS[parts.fcn] === "username" ||
        EXACT_HINTS[parts.rfcn] === "username" ||
        EXACT_HINTS[parts.datatest] === "username" ||
        EXACT_HINTS[parts.datatestid] === "username" ||
        EXACT_HINTS[parts.dataname] === "username";
      if (!(sig >= 1 || explicit)) return { role: null, score: 0, all: candidates, parts };
    }

    return { role: best.role, score: best.score, all: candidates, parts };
  }

  function prepareProfileValues(profile) {
    const p = profile?.profile || profile || {};
    const first = p.firstname || p.firstName || "";
    const last = p.lastname || p.lastName || "";
    const fullname = (p.fullname || p.fullName || `${first} ${last}`.trim()).trim();
    const password = p.activePassword === "submissionPassword" ? (p.submissionPassword || "") : (p.emailPassword || p.password || "");
    return {
      firstname: first,
      lastname: last,
      fullname,
      username: p.username || "",
      email: p.submissionEmail || p.email || "",
      busEmail: p.businessEmail || p.workEmail || "",
      password,
      phone: p.phone || p.number || p.phoneNumber || "",
      website: p.website || "",
      title: p.title || p.resumeHeadLine || "",
      company: p.company || fullname || "",
      description: p.description || p.bio || "",
      address: p.address || "",
      city: p.city || "",
      state: p.state || "",
      postcode: p.postcode || p.zip || "",
      country: p.country || "",
      location: p.location || "",
      facebook: p.facebook || "",
      instagram: p.instagram || "",
      twitter: p.twitter || p.x || "",
      linkedin: p.linkedin || "",
      youtube: p.youtube || "",
      category: p.category || "",
      subcategory: p.subcategory || p.subCategory || "",
    };
  }

  // ------- Rich editors -------
  function fillTinyMCEFromTextarea(textareaEl, v, force) {
    try {
      const id = textareaEl.id || textareaEl.name;
      if (!id) return false;
      const tm = window.tinymce || window.tinyMCE;
      if (tm?.get) {
        const ed = tm.get(id);
        if (ed) {
          const edBody = ed.getBody?.();
          if (edBody && !canFillEditor(edBody, force)) return false;
          ed.setContent(v);
          if (edBody) edBody.dataset.rowfiller = "filled";
          try { ed.fire("change"); } catch {}
          textareaEl.value = v;
          textareaEl.dataset.rowfiller = "filled";
          DEBUG && log(`[rich] TinyMCE setContent id=${id}`);
          return true;
        }
      }
      const ifr =
        document.getElementById(`${id}_ifr`) ||
        textareaEl.closest(".wp-editor-wrap")?.querySelector('iframe[id$="_ifr"]');
      if (ifr?.contentWindow?.document?.body) {
        const body = ifr.contentDocument.body;
        if (!canFillEditor(body, force)) return false;
        body.innerHTML = v;
        body.dataset.rowfiller = "filled";
        try { body.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
        textareaEl.value = v;
        textareaEl.dataset.rowfiller = "filled";
        DEBUG && log(`[rich] Iframe body filled id=${id}_ifr`);
        return true;
      }
    } catch (e) { warn("fillTinyMCE error", e?.message || e); }
    return false;
  }

  const RICH_EDITOR_SEL =
    [
      '[contenteditable="true"][role="textbox"]',
      '.ql-editor[contenteditable="true"]',
      '.quill .ql-editor',
      '.tiptap.ProseMirror[contenteditable="true"]',
      '.ProseMirror[contenteditable="true"]',
      '.ricos-tiptap-editor [contenteditable="true"]',
      '.ricos-editor [contenteditable="true"]',
      '.fr-view[contenteditable="true"]',
      '.fr-element[contenteditable="true"]',
      '[data-hook*="editor"] [contenteditable="true"]'
    ].join(', ');

  function fillRichEditor(root, v, force) {
    try {
      const base = root || document;
      let ce = Array.from(base.querySelectorAll(RICH_EDITOR_SEL)).find(isVisible);
      if (!ce && base !== document) {
        ce = Array.from(document.querySelectorAll(RICH_EDITOR_SEL)).find(isVisible);
      }
      if (ce && canFillEditor(ce, force)) {
        if (ce.innerHTML !== undefined) ce.innerHTML = v;
        else ce.innerText = v;
        try { ce.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
        ce.dataset && (ce.dataset.rowfiller = "filled");
        DEBUG && log(`[rich] contenteditable filled`);
        return true;
      }
    } catch {}
    return false;
  }

  function fillNearestContentEditable(container, v, force) {
    try {
      const ce = container.querySelector('[contenteditable="true"], .mce-content-body, div[role="textbox"], .ql-editor[contenteditable="true"]');
      if (ce && canFillEditor(ce, force)) {
        if (ce.innerHTML !== undefined) ce.innerHTML = v; else ce.innerText = v;
        try { ce.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
        ce.dataset && (ce.dataset.rowfiller = "filled");
        DEBUG && log(`[rich] contenteditable filled`);
        return true;
      }
    } catch {}
    return false;
  }

  function firePacEvents(el) {
    try { el.focus(); } catch {}
    try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch {}
    try { el.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
    try { el.blur(); } catch {}
  }

  function toSocialURL(role, v) {
    if (!v) return v;
    let handle = String(v).trim();
    if (looksLikeURL(handle)) return handle;
    handle = handle.replace(/^@/, "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (!handle) return v;
    switch (role) {
      case "facebook": return `https://facebook.com/${handle}`;
      case "instagram": return `https://instagram.com/${handle}`;
      case "twitter": return `https://x.com/${handle}`;
      case "linkedin": return /company|in\//.test(handle) ? `https://linkedin.com/${handle}` : `https://linkedin.com/in/${handle}`;
      case "youtube": return /^@/.test(v) ? `https://youtube.com/${handle}` : `https://youtube.com/@${handle}`;
      default: return v;
    }
  }

  // ------- Fill logic -------
  // fromMapping: when true, role came from site_mappings (user explicitly mapped) — skip strict role guards for username
  function tryFill(el, role, vals, force, parts, idx, fromMapping, editorForce = force) {
    if (!el) return { ok: false, why: "no-el" };

    // Rich editors for description/about/bio/story
    if (role === "description" || role === "bio" || role === "about") {
      const v = vals.description; if (!v) return { ok: false, why: "no-value-for-description" };
      if (el.isContentEditable && isVisible(el)) {
        if (!canFillEditor(el, editorForce)) return { ok: false, why: "editor-already-filled" };
        insertIntoEditable(el, v);
        DEBUG && log(`[fill] #${idx} description → contenteditable`);
        return { ok: true };
      }
      if (fillRichEditor(el.parentElement || document, v, editorForce)) return { ok: true };
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "textarea") {
        const style = (el.getAttribute("style") || "").toLowerCase();
        const hiddenish = style.includes("display: none") || el.getAttribute("aria-hidden") === "true" || !isVisible(el);
        if (hiddenish) {
          const ok = fillTinyMCEFromTextarea(el, v, editorForce) || fillRichEditor(document, v, editorForce);
          return { ok, why: ok ? "" : "rich-editor-not-found" };
        }
      }
    }

    if (!isVisible(el)) return { ok: false, why: "not-visible" };
    if (!force && alreadyFilled(el)) return { ok: false, why: "already-filled" };
    if (role === "otp") return { ok: false, why: "otp-skip" };

    let v = vals[role];

    if ((role === "firstname" || role === "lastname") && !v && vals.fullname) {
      const t = vals.fullname.trim().split(/\s+/).filter(Boolean);
      if (t.length) {
        if (role === "firstname") v = t[0];
        if (role === "lastname") v = t.length > 1 ? t[t.length - 1] : "";
      }
    }
    if (role === "fullname" && !v) v = [vals.firstname, vals.lastname].filter(Boolean).join(" ").trim();
    if (!v && role === "busEmail" && vals.email) v = vals.email;
    if (role === "password2") v = vals.password;
    if (role === "email2") v = vals.email || vals.busEmail;
    if (!v) return { ok: false, why: `no-value-for-${role}` };

    const tag = (el.tagName || "").toLowerCase();
    const type = (el.type || "").toLowerCase();

    if ((role === "email" || role === "busEmail" || role === "email2") && !looksLikeEmail(v)) return { ok: false, why: "value-not-email" };
    if (role === "phone") {
      if (!looksLikePhone(v)) return { ok: false, why: "value-not-phone" };
      if (NEG.price.some((rx) => rx.test(parts.combined))) return { ok: false, why: "price-context" };
    }
    if (role === "website" && !looksLikeURL(v)) return { ok: false, why: "value-not-url" };

    if (role === "username") {
      // "Email or Username" fields: allow either (looksLikeUser OR looksLikeEmail)
      if (!looksLikeUser(v) && !looksLikeEmail(v)) return { ok:false, why:"value-not-username" };

      // When role comes from site_mappings, user explicitly chose this field — skip strict element checks
      if (!fromMapping) {
        const sig = usernameSignalsUltra(parts, el);
        const hasDirectToken =
          /\b(user\s*name|username|login|userid|user_login|uname)\b/i
            .test([parts.label, parts.name, parts.id, parts.fcn, parts.rfcn, parts.datatest, parts.datatestid, parts.dataname].join(" "));
        const explicit =
          EXACT_HINTS[parts.name] === "username" || EXACT_HINTS[parts.id] === "username" ||
          EXACT_HINTS[parts.wrapperName] === "username" || EXACT_HINTS[parts.fcn] === "username" ||
          EXACT_HINTS[parts.rfcn] === "username" || EXACT_HINTS[parts.datatest] === "username" ||
          EXACT_HINTS[parts.datatestid] === "username" || EXACT_HINTS[parts.dataname] === "username";
        if (isExplicitNonUsername(parts)) return { ok:false, why:"explicit-non-username-field" };
        if (["email","password","tel","url","number"].includes(type)) return { ok:false, why:"bad-input-type" };
        if (!(hasDirectToken || explicit || sig >= 2)) return { ok:false, why:"insufficient-direct-username-signal" };
        if (NEG.social.some((rx) => rx.test(parts.combined))) return { ok:false, why:"social-context" };
      }
    }

    if (role === "postcode") {
      const looksLikeZip = (z) => !!z && /^[A-Za-z0-9 \-]{3,10}$/.test(z);
      if (!looksLikeZip(v)) return { ok: false, why: "value-not-zip" };
      if (/\d/.test(v) === false && v.length > 4) return { ok: false, why: "zip-no-digits" };
    }

    if (role === "address") {
      const isAddr2 =
        NEG.addressLine2.some((rx) => rx.test(parts.combined)) ||
        /(^|[^a-z])address2([^a-z]|$)/i.test(parts.name) ||
        /(^|[^a-z])address2([^a-z]|$)/i.test(parts.id);
      if (isAddr2) return { ok: false, why: "addr2-context" };
    }

    if (role === "title" && /^name$/.test(parts.label)) return { ok: false, why: "label-name-title-guard" };
    if (role === "fullname" && looksLikeEmail(v)) return { ok: false, why: "fullname-looks-like-email" };

    if (["facebook","instagram","twitter","linkedin","youtube"].includes(role)) {
      v = toSocialURL(role, v);
      if (!looksLikeURL(v)) return { ok: false, why: "social-url-invalid" };
    }

    if (tag === "select") {
      for (const opt of Array.from(el.options || [])) {
        if (!opt) continue;
        if (
          (opt.value && String(opt.value).toLowerCase() === String(v).toLowerCase()) ||
          (opt.text && String(opt.text).toLowerCase() === String(v).toLowerCase())
        ) {
          el.value = opt.value;
          try { el.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
          el.dataset.rowfiller = "filled";
          DEBUG && log(`[fill] #${idx} select role=${role}`);
          return { ok: true };
        }
      }
      return { ok: false, why: "select-no-match" };
    }

    const isPac = isPacField(el);

    if (el.isContentEditable) {
      if (!canFillEditor(el, editorForce)) return { ok: false, why: "editor-already-filled" };
      insertIntoEditable(el, v);
      DEBUG && log(`[fill] #${idx} contenteditable role=${role}`);
      return { ok: true };
    }

    setNativeValue(el, v);
    if (isPac) firePacEvents(el);
    el.dataset.rowfiller = "filled";
    DEBUG && log(`[fill] #${idx} input role=${role}${isPac ? " (PAC)" : ""}`);
    return { ok: true };
  }

  // --- Site-specific fill: dataset ki mapping se direct selector → fill ---
  // site = { mappings, formSelector? }. formSelector = same URL pe login/signup alag forms ke liye; root = form ya document
  function doFillWithMappings(profile, site, force) {
    try {
      const mappings = site?.mappings || site;
      if (!mappings || typeof mappings !== "object") return { filled: 0, handled: false };
      const formSel = String(site?.formSelector || "").trim();
      const root = formSel ? document.querySelector(formSel) : document;
      if (formSel && !root) { DEBUG && log("[site-mapping] formSelector not found:", formSel); return { filled: 0, handled: false }; }
      const vals = prepareProfileValues(profile);
      let filled = 0, kept = 0;
      for (const [role, sel] of Object.entries(mappings)) {
        if (!role || !sel) continue;
        const selector = typeof sel === "string" ? sel : (sel && sel.selector);
        if (!selector) continue;
        const el = root.querySelector(selector);
        if (!el || !isVisible(el)) continue;
        // Auto run: site defaults may be replaced, but never what the user typed or we already filled
        if (!force && (userEdited.has(el) || (el.dataset.rowfiller === "filled" && alreadyFilled(el)))) { kept++; continue; }
        const parts = ctx(el);
        const res = tryFill(el, role, vals, true, parts, 0, true, force);
        if (res?.ok) filled++;
      }
      DEBUG && log(`[site-mapping] filled=${filled} from ${Object.keys(mappings).length} mappings` + (formSel ? " (form:" + formSel + ")" : ""));
      return { filled, handled: filled > 0 || kept > 0 };
    } catch (e) { warn("doFillWithMappings error", e?.message || e); return { filled: 0, handled: false }; }
  }

  function doFill(profile, force = false) {
    try {
      const vals = prepareProfileValues(profile);
      const nodes = Array.from(document.querySelectorAll("input, textarea, select, [contenteditable='true']"));
      nodes.sort((a, b) => (a.getBoundingClientRect().top || 0) - (b.getBoundingClientRect().top || 0));
      let filled = 0; const used = new Set(); let idx = 0;
      DEBUG && log(`--- scan start (${nodes.length} fields) @ ${new Date().toISOString()} ---`);
      for (const el of nodes) {
        idx++;
        const type = (el.type || "").toLowerCase();
        if (["hidden","submit","button","reset","image","file","checkbox","radio"].includes(type) && el.tagName !== "TEXTAREA") continue;
        let det = detectRoleAndScore(el);
        const parts = det?.parts || ctx(el);
        if (DEBUG) {
          const baseRow = {
            "#": idx, tag: el.tagName?.toLowerCase(), type, name: el.name || "", id: el.id || "",
            ph: el.placeholder || "", label: parts.label, wrapper: parts.wrapperName, fcn: parts.fcn,
            dtest: parts.datatest, dtestid: parts.datatestid,
            chosen: det?.role || null, score: det?.score || 0, min: force ? T_FORCE : T_AUTO,
          };
          log("[cand]", baseRow);
        }
        if (!det || !det.role) { DEBUG && log(`[skip] #${idx} undecided/ambiguous`); continue; }
        const min = force ? T_FORCE : T_AUTO;
        if (det.score < min) { DEBUG && log(`[skip] #${idx} below-threshold score=${det.score} < ${min}`); continue; }

        const singleRoles = new Set([
          "email","busEmail","password","firstname","lastname","fullname","phone","city","state","postcode","country",
          "website","facebook","instagram","twitter","linkedin","youtube","title","company","category","subcategory",
        ]);
        if (singleRoles.has(det.role) && used.has(det.role)) { DEBUG && log(`[skip] #${idx} duplicate-role ${det.role}`); continue; }

        const res = tryFill(el, det.role, vals, force, parts, idx);
        if (res.ok) {
          filled++; used.add(det.role);
          DEBUG && log(`[match] #${idx} role=${det.role} score=${det.score} thr=${min} name=${el.name || ""} id=${el.id || ""} label="${parts.label}" wrap="${parts.wrapperName}" fcn="${parts.fcn}" dtest="${parts.datatest}" dtestid="${parts.datatestid}"`);
        } else {
          DEBUG && log(`[skip] #${idx} role=${det.role} reason=${res.why}`);
        }
      }

      // Fallback for description-rich editors
      if ((vals.description || "").trim()) {
        fillRichEditor(document, vals.description, force);
        const tAreas = Array.from(document.querySelectorAll("textarea[id], textarea[name]"));
        for (const ta of tAreas) {
          const idn = (ta.id || ta.name || "").toLowerCase();
          const lab = extractLabelText(ta).toLowerCase();
          const looksDesc =
            idn === "description" || /\bdescription\b/.test(lab) ||
            ta.closest(".wp-editor-wrap")?.id?.toLowerCase()?.includes("description");
          if (!looksDesc) continue;
          if (fillTinyMCEFromTextarea(ta, vals.description, force) || fillNearestContentEditable(ta.closest(".wp-editor-wrap") || document, vals.description, force)) {
            filled++; DEBUG && log(`[rich-pass] description filled via editor (textarea link)`); break;
          }
        }
      }

      DEBUG && log(`--- scan done: filled=${filled} ---`);
      return filled;
    } catch (e) { warn("doFill error", e?.message || e); return 0; }
  }

  // --- Dataset: site match → site-specific fill; warna general fill ---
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

  // Same URL pe login+signup: sab matching sites lao; formSelector se pehla jiska form mile aur fill ho use karo
  function findMatchingSites(sites, href) {
    if (!Array.isArray(sites) || !href) return [];
    const out = [];
    try {
      const u = new URL(href);
      const host = (u.hostname || "").toLowerCase();
      const path = (u.pathname || "").toLowerCase();
      for (const s of sites) {
        const up = String(s.urlPattern || "").trim().toLowerCase();
        if (!up) continue;
        const hostMatch = host === up || host.endsWith("." + up);
        if (!hostMatch) continue;
        const pp = String(s.pathPattern || "").trim().toLowerCase();
        if (pp && !path.startsWith(pp)) continue;
        if (s?.mappings && Object.keys(s.mappings).length > 0) out.push(s);
      }
    } catch (e) {}
    return out;
  }

  async function runFill(profile, force) {
    const { sites } = await getSiteMappings();
    const matches = findMatchingSites(sites, location.href);
    for (const site of matches) {
      const { filled, handled } = doFillWithMappings(profile, site, force);
      // handled = mapped fields are already done; don't fall through to the generic fill
      if (handled) {
        DEBUG && log("[runFill] using site mapping:", site.name || site.id);
        return filled;
      }
    }
    return doFill(profile, force);
  }

  // ------- Messaging & autorun -------
  try {
    chrome?.runtime?.onMessage?.addListener((msg, sender, sendResponse) => {
      if (!msg?.action) return;
      if (["autofill","autofillProfile","autofillAuth","runFill"].includes(msg.action)) {
        const go = async (profile) => {
          const res = await safeGet(["autofillEnabled"]);
          const enabled = res?.autofillEnabled !== undefined ? res.autofillEnabled : true;
          // Auto Run tabs fill even when the Autofill toggle is off
          if (!enabled && !msg.force && !msg.runner) { sendResponse({ ok: false, filled: 0, error: "disabled" }); return; }
          const filled = await runFill(profile, !!msg.force);
          sendResponse({ ok: filled > 0, filled, captcha: hasCaptcha() });
        };
        if (msg.profile) go(msg.profile);
        else safeGet(["profile"]).then((r) => go(r?.profile || null));
        return true;
      }
      if (msg.action === "toggleAutofill") { sendResponse({ ok: true }); return true; }
    });
  } catch {}

  // CAPTCHA the user has to solve. Invisible reCAPTCHA v3 (the corner badge) needs no user step.
  const CAPTCHA_SEL = [
    'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="challenges.cloudflare.com"]',
    'iframe[src*="arkoselabs"]', 'iframe[src*="funcaptcha"]', ".g-recaptcha", ".h-captcha", ".cf-turnstile",
    'img[src*="captcha" i]', 'img[alt*="captcha" i]', 'input[name*="captcha" i]', 'input[id*="captcha" i]',
  ].join(", ");
  function hasCaptcha() {
    try {
      return Array.from(document.querySelectorAll(CAPTCHA_SEL)).some((el) => {
        if (el.closest(".grecaptcha-badge")) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 40 && r.height >= 20 && getComputedStyle(el).visibility !== "hidden";
      });
    } catch { return false; }
  }

  // Tell the background when a CAPTCHA shows up later (e.g. after the user clicks a button).
  // Top frame only, once per page; the background ignores tabs that aren't in an Auto Run.
  let captchaReported = false, captchaTimer = null;
  const scheduleCaptchaCheck = () => {
    if (captchaReported || window !== window.top || captchaTimer) return;
    captchaTimer = setTimeout(() => {
      captchaTimer = null;
      if (!isExtAlive() || !hasCaptcha()) return;
      captchaReported = true;
      try { chrome.runtime.sendMessage({ action: "hfCaptcha" }, () => void chrome.runtime.lastError); } catch {}
    }, 700);
  };

  let autorunTimer = null;
  const scheduleAutorun = (delay = 200) => {
    if (autorunTimer) clearTimeout(autorunTimer);
    autorunTimer = setTimeout(async () => {
      const res = await safeGet(["autofillEnabled", "profile"]);
      const enabled = res?.autofillEnabled !== undefined ? res.autofillEnabled : true;
      const profile = res?.profile;
      if (!enabled || !profile) return;
      try { await runFill(profile, false); } catch (e) { warn("autorun error", e?.message || e); }
    }, delay);
  };

  function autorun() { scheduleAutorun(60); scheduleAutorun(500); }
  if (document.readyState === "complete" || document.readyState === "interactive") autorun();
  else window.addEventListener("DOMContentLoaded", autorun, { once: true });

  if (window.MutationObserver) {
    const mo = new MutationObserver(() => { scheduleAutorun(160); scheduleCaptchaCheck(); });
    try { mo.observe(document.documentElement, { childList: true, subtree: true }); } catch {}
  }

  (function hookHistory() {
    try {
      const push = history.pushState; const rep = history.replaceState;
      history.pushState = function () { try { push.apply(this, arguments); } finally { scheduleAutorun(160); } };
      history.replaceState = function () { try { rep.apply(this, arguments); } finally { scheduleAutorun(160); } };
      window.addEventListener("popstate", () => scheduleAutorun(160));
    } catch {}
  })();

  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") scheduleAutorun(120); });

  DEBUG && log("HyperFill v10.0 ready on", HOST);
})();
