(() => {
  if (globalThis.__metisConnected) return;
  globalThis.__metisConnected = true;
  // Clear placeholders left by an invalidated extension after an update.
  document.querySelectorAll(".metis-row, button.metis-setup").forEach(node => node.remove());
  document.querySelectorAll(".metis-collapsed").forEach(node => node.classList.remove("metis-collapsed"));

  const cards = [
    ".feed-shared-update-v2", ".occludable-update", "[data-urn^='urn:li:activity:']",
    "[data-component-type='sdui/feed-update']", "[data-view-name='feed-full-update']",
    "[role='feed'] > article", "main article",
    "[data-testid='mainFeed'] [role='listitem']",
    ":is(main, [role='main'], [role='feed']) [role='listitem']:has([data-testid='expandable-text-box'])",
  ].join(",");
  const bodies = [
    ".update-components-text", ".feed-shared-update-v2__description",
    ".feed-shared-text", "[data-testid='expandable-text-box']",
    "[data-view-name='feed-commentary']",
  ].join(",");
  let settings, run, notice, timer;
  const mutations = new MutationObserver(schedule);
  let status = "Open the LinkedIn feed to filter posts.";
  // Match home tabs, but leave post permalinks and profile pages alone.
  const inFeed = () => /^\/feed(?:\/(?:foryou|network|following))?\/?$/i.test(location.pathname);

  const excluded = ".comments-comment-item, .comments-comments-list, [data-view-name*='comment-item'], [data-testid*='comment-item'], [role='textbox'], aside, nav";
  const postMenu = "button[aria-label^='Open control menu' i], [data-view-name='feed-control-menu']";

  function readPost(card) {
    let body = [...card.querySelectorAll(bodies)].find(node =>
      !node.closest(excluded) && node.textContent.trim());
    if (!body && card.querySelector(postMenu)) {
      // Some layouts use generated classes and plain paragraphs for commentary.
      const paragraphs = [...card.querySelectorAll("p")].filter(node =>
        !node.closest(excluded + ", header, button, a, [role='button'], footer"));
      body = paragraphs.sort((a, b) => b.textContent.length - a.textContent.length)[0];
    }
    const text = body?.textContent.replace(/\s+/g, " ").trim().slice(0, 4000) || "";
    // Image-only ads can have a disclosure but no commentary. A generic
    // "Learn more" link alone is not evidence of a sponsored post.
    if (settings?.selected.includes("Marketing") && /promoted|sponsored/i.test(card.textContent)) {
      for (const label of card.querySelectorAll("span, p, small")) {
        if (!label.closest(excluded + "," + bodies) && /^(promoted|sponsored)$/i.test(label.textContent.trim())) {
          return "Sponsored advertisement. " + text;
        }
      }
    }
    return text;
  }

  function imageSources(card) {
    if (!settings.images || settings.engine === "chrome") return [];
    const sources = [];
    for (const image of card.querySelectorAll("img")) {
      const url = image.currentSrc || image.src;
      if (!/^https:\/\/([a-z0-9-]+\.)+licdn\.com\//i.test(url)) continue;
      if (/profile-displayphoto|company-logo|profile-framedphoto|profile-backgroundimage/i.test(url)) continue;
      if (image.closest(".comments-comments-list, .comments-comment-item, header, button[aria-label*='profile' i]")) continue;
      if (image.naturalWidth < 160 || image.naturalHeight < 100) continue;
      if (!sources.includes(url)) sources.push(url);
      if (sources.length === 3) break;
    }
    return sources;
  }

  // Image work runs independently so OCR never blocks text filtering.
  async function processImages(current) {
    if (!current.local || !settings?.images || current.scanning || document.hidden) return;
    current.scanning = true;
    try {
      for (const [card, entry] of current.posts) {
        if (current !== run || document.hidden || !inFeed()) return;
        if (!entry.near || !entry.done || entry.row || entry.revealed || !entry.images.length) continue;
        while (entry.next < entry.images.length && entry.near) {
          if (!card.isConnected || current.posts.get(card) !== entry) break;
          const url = entry.images[entry.next++];
          current.reading = true;
          const data = await chrome.runtime.sendMessage({ type: "metis:image", url }).catch(() => null);
          current.reading = false;
          if (current !== run || !inFeed()) return;
          if (!card.isConnected || current.posts.get(card) !== entry ||
              entry.text !== readPost(card) || !imageSources(card).includes(url)) break;
          if (!data || data.failed) current.imageErrors++;
          if (!data) continue;
          if (!data.failed) current.imagesChecked++;
          const topic = current.local([entry.text, data.text, data.objects].join(" "));
          if (topic) {
            collapse(card, entry, topic, true);
            break;
          }
        }
      }
    } finally {
      current.scanning = false;
    }
  }

  function show(card, entry) {
    card.classList.remove("metis-collapsed");
    entry.row?.remove();
    entry.row = null;
  }

  function collapse(card, entry, topic, imageMatch = false) {
    const row = document.createElement("div");
    row.className = "metis-row";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Show post";
    button.onclick = () => {
      entry.revealed = true;
      show(card, entry);
    };
    row.append("Metis · Hidden for " + topic + (imageMatch ? " (image)" : ""), button);
    card.before(row);
    entry.row = row;
    card.classList.add("metis-collapsed");
  }

  function stop() {
    notice?.remove();
    notice = null;
    if (!run) return;
    clearTimeout(run.retry);
    run.controller.abort();
    run.observer.disconnect();
    for (const [card, entry] of run.posts) show(card, entry);
    run = null;
  }

  function showSetup(current, message, disabled) {
    if (!notice) {
      notice = document.createElement("button");
      notice.className = "metis-setup";
      notice.onclick = () => startModel(current, "manual");
      document.body.append(notice);
    }
    notice.disabled = disabled;
    notice.textContent = "Metis · " + message;
    status = message;
  }

  // Chrome can finish a download initiated in the popup or another tab.
  function watchDownload(current, previous) {
    current.retry = setTimeout(async () => {
      const state = await Metis.availability();
      if (current !== run || current.starting || current.session) return;
      if (state === "available" || (state === "downloading" && previous !== state)) {
        return startModel(current, state);
      }
      if (state === "downloadable" || state === "downloading") {
        if (state === "downloadable" && previous !== state) {
          showSetup(current, "Download Chrome AI to filter posts", false);
        }
        watchDownload(current, state);
      } else {
        showSetup(current, "Chrome AI unavailable · Retry setup", false);
      }
    }, previous === "downloadable" ? 5000 : 2000);
  }

  async function startModel(current, state) {
    if (current !== run || current.starting || current.session) return;
    clearTimeout(current.retry);
    current.starting = true;
    status = "Starting Chrome AI…";
    if (notice || state !== "available") showSetup(current, status, true);
    try {
      const session = await Metis.createModel(current.controller.signal, percent => {
        if (current === run && current.starting) {
          showSetup(current, "Downloading Chrome AI · " + percent + "%", true);
        }
      });
      if (current !== run) return session.destroy();
      notice?.remove();
      notice = null;
      current.session = session;
      status = "Ready. Looking for posts…";
      scan();
    } catch (error) {
      if (current !== run) return;
      if (state === "downloadable" || state === "downloading") {
        const downloading = state === "downloading";
        showSetup(current, downloading ? "Check Chrome AI download" : "Download Chrome AI to filter posts", false);
        watchDownload(current, state);
      } else {
        showSetup(current, "Retry Chrome AI setup · " + error.message, false);
        watchDownload(current, "downloadable");
      }
    } finally {
      current.starting = false;
    }
  }

  async function begin() {
    const current = run = {
      controller: new AbortController(), posts: new Map(), topics: Metis.topics(settings),
      imagesChecked: 0, imageErrors: 0, cache: new Map(), busy: false, session: null,
      observer: new IntersectionObserver(entries => {
        if (current !== run) return;
        for (const item of entries) {
          const post = current.posts.get(item.target);
          if (post) post.near = item.isIntersecting;
        }
        processQueue(current);
      }, { rootMargin: "500px" }),
    };
    if (settings.engine !== "chrome") {
      current.local = MetisLite.compile(current.topics);
      status = "Looking for posts…";
      scan();
      return;
    }
    status = "Checking Chrome AI…";
    const state = await Metis.availability();
    if (current !== run) return;
    if (state === "downloadable" && !navigator.userActivation.isActive) {
      showSetup(current, "Download Chrome AI to filter posts", false);
      watchDownload(current, state);
      return;
    }
    if (state !== "unavailable") return startModel(current, state);
    status = "Chrome AI unavailable. Check Chrome version, device support and AI settings.";
  }

  // Only one inference at a time. A fresh clone keeps each post independent.
  async function processQueue(current) {
    if (current.busy || (!current.local && !current.session)) return;
    current.busy = true;
    const signal = current.controller.signal;
    try {
      for (const [card, entry] of current.posts) {
        if (signal.aborted) return;
        if (!entry.near || entry.done || !card.isConnected) continue;
        const { text } = entry;
        let topic = current.cache.get(text);
        if (topic === undefined) {
          status = "Checking posts…";
          let session;
          try {
            if (current.local) {
              topic = current.local(text);
            } else {
              session = await current.session.clone({ signal });
              topic = await Metis.classify(session, text, current.topics, signal);
            }
            if (current.cache.size >= 100) current.cache.delete(current.cache.keys().next().value);
            current.cache.set(text, topic);
          } catch {
            if (signal.aborted) return;
            entry.done = true;
            status = "Could not classify a post. It was left visible.";
            continue;
          } finally {
            session?.destroy();
          }
        }
        if (signal.aborted || !inFeed()) return;
        entry.done = true;
        if (!card.isConnected || current.posts.get(card) !== entry || readPost(card) !== text) continue;
        if (topic) collapse(card, entry, topic);
        status = "Filtering your feed on this device.";
      }
    } finally {
      current.busy = false;
      if (!signal.aborted) processImages(current);
      if (!signal.aborted && [...current.posts.values()].some(p => p.near && !p.done)) schedule();
    }
  }

  function scan() {
    if (!settings) return;
    if (!inFeed()) {
      stop();
      status = "Open the LinkedIn feed to filter posts.";
      return;
    }
    if (!run) return begin();
    if (!run.local && !run.session) return;
    const { posts, observer } = run;
    for (const [card, entry] of posts) {
      if (!card.isConnected || !card.matches(cards) || readPost(card) !== entry.text ||
          imageSources(card).join("\n") !== entry.images.join("\n")) {
        observer.unobserve(card);
        posts.delete(card);
        show(card, entry);
      } else if (entry.row && entry.row.nextElementSibling !== card) {
        card.before(entry.row);
      }
    }
    const candidates = document.querySelectorAll(cards);
    run.detected = 0;
    for (const card of candidates) {
      if (card.parentElement?.closest(cards) || card.closest(excluded)) continue;
      run.detected++;
      if (posts.has(card)) continue;
      const text = readPost(card);
      const images = imageSources(card);
      if (!text && !images.length) continue;
      posts.set(card, { text, images, next: 0, near: false, done: false });
      observer.observe(card);
    }
    processQueue(run);
  }

  function schedule() {
    if (timer || !settings) return;
    timer = setTimeout(() => { timer = null; scan(); }, 180);
  }

  let revision = 0;
  async function configure() {
    const version = ++revision;
    const next = await chrome.storage.local.get(Metis.defaults);
    if (version !== revision) return;
    const topics = Metis.topics(next);
    if (!next.enabled || !topics.length) {
      mutations.disconnect();
      stop();
      settings = null;
      return;
    }
    settings = next;
    // Topic changes do not affect an in-flight model download.
    if (run && !run.local && !run.session && next.engine === "chrome" && inFeed()) {
      run.topics = topics;
      return;
    }
    stop();
    mutations.observe(document.body, { subtree: true, childList: true, characterData: true });
    scan();
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message === "metis:highlight") {
      scan();
      for (const [card, entry] of run?.posts || []) {
        const node = entry.row || card;
        node.classList.add("metis-highlight");
        setTimeout(() => node.classList.remove("metis-highlight"), 5000);
      }
      reply(run?.posts.size || 0);
      return;
    }
    if (message === "metis:status") {
      let checked = 0, hidden = 0;
      for (const entry of run?.posts.values() || []) {
        if (entry.done) checked++;
        if (entry.row) hidden++;
      }
      reply({ status, onFeed: inFeed(), detected: run?.detected, readable: run?.posts.size, checked, hidden, images: run?.imagesChecked, reading: run?.reading, errors: run?.imageErrors, needsSetup: Boolean(notice && !notice.disabled) });
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") configure();
  });
  document.addEventListener("load", event => {
    if (settings?.images && event.target instanceof HTMLImageElement) schedule();
  }, true);
  document.addEventListener("visibilitychange", schedule);
  window.navigation?.addEventListener("navigatesuccess", schedule);
  configure();
})();
