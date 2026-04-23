// Content script: hover button on images + floating overlay analyzer.

(() => {
  if (window.__metisLoaded) return;
  window.__metisLoaded = true;

  // ---------- Tiny, safe Markdown renderer ----------
  // Handles: headings, bold, italics, inline code, code fences, lists (ul/ol),
  // blockquotes, horizontal rules, links, paragraphs, line breaks.
  function escapeHtml(s) {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function renderInline(s) {
    // Escape first, then apply inline rules on the escaped string.
    let t = escapeHtml(s);
    // inline code
    t = t.replace(/`([^`]+?)`/g, (_, c) => `<code>${c}</code>`);
    // bold **text** or __text__
    t = t.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
    t = t.replace(/__([^_]+?)__/g, "<strong>$1</strong>");
    // italics *text* or _text_
    t = t.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>");
    t = t.replace(/(^|[^_])_([^_\n]+?)_(?!_)/g, "$1<em>$2</em>");
    // links [text](url)
    t = t.replace(
      /\[([^\]]+)\]\((https?:[^\s)]+)\)/g,
      (_, label, url) =>
        `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`,
    );
    return t;
  }
  function renderMarkdown(src) {
    const lines = src.replace(/\r\n?/g, "\n").split("\n");
    let html = "";
    let i = 0;
    let inList = null; // 'ul' | 'ol' | null
    let paraBuf = [];

    const flushPara = () => {
      if (paraBuf.length) {
        html += "<p>" + paraBuf.map(renderInline).join("<br/>") + "</p>";
        paraBuf = [];
      }
    };
    const closeList = () => {
      if (inList) {
        html += `</${inList}>`;
        inList = null;
      }
    };

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      const fence = line.match(/^\s*```(\w+)?\s*$/);
      if (fence) {
        flushPara();
        closeList();
        const lang = fence[1] || "";
        i++;
        const codeLines = [];
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++; // consume closing fence
        html += `<pre><code${lang ? ` class="lang-${lang}"` : ""}>${escapeHtml(codeLines.join("\n"))}</code></pre>`;
        continue;
      }

      // Blank line — paragraph/list break
      if (/^\s*$/.test(line)) {
        flushPara();
        closeList();
        i++;
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
        flushPara();
        closeList();
        html += "<hr/>";
        i++;
        continue;
      }

      // Heading
      const h = line.match(/^\s*(#{1,6})\s+(.*)$/);
      if (h) {
        flushPara();
        closeList();
        const level = h[1].length;
        html += `<h${level}>${renderInline(h[2].trim())}</h${level}>`;
        i++;
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        flushPara();
        closeList();
        const quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        html += `<blockquote>${renderInline(quote.join(" "))}</blockquote>`;
        continue;
      }

      // Unordered list
      const ul = line.match(/^\s*[-*+]\s+(.*)$/);
      if (ul) {
        flushPara();
        if (inList !== "ul") {
          closeList();
          html += "<ul>";
          inList = "ul";
        }
        html += `<li>${renderInline(ul[1])}</li>`;
        i++;
        continue;
      }

      // Ordered list
      const ol = line.match(/^\s*\d+\.\s+(.*)$/);
      if (ol) {
        flushPara();
        if (inList !== "ol") {
          closeList();
          html += "<ol>";
          inList = "ol";
        }
        html += `<li>${renderInline(ol[1])}</li>`;
        i++;
        continue;
      }

      // Default: paragraph line
      closeList();
      paraBuf.push(line);
      i++;
    }
    flushPara();
    closeList();
    return html;
  }

  // ---------- Hover button ----------
  const hoverBtn = document.createElement("button");
  hoverBtn.className = "metis-hover-btn";
  hoverBtn.type = "button";
  hoverBtn.title = "Analyze with Metis";
  hoverBtn.textContent = "◎";
  hoverBtn.style.display = "none";
  document.documentElement.appendChild(hoverBtn);

  let hoverImg = null;

  function positionHoverBtn(img) {
    const r = img.getBoundingClientRect();
    if (r.width < 60 || r.height < 60) {
      hoverBtn.style.display = "none";
      return;
    }
    hoverBtn.style.display = "flex";
    hoverBtn.style.top = window.scrollY + r.top + 6 + "px";
    hoverBtn.style.left = window.scrollX + r.right - 34 + "px";
  }

  document.addEventListener(
    "mouseover",
    (e) => {
      const t = e.target;
      if (t instanceof HTMLImageElement && t.src) {
        hoverImg = t;
        positionHoverBtn(t);
      }
    },
    true,
  );

  document.addEventListener(
    "mouseout",
    (e) => {
      if (
        e.target === hoverImg &&
        !e.relatedTarget?.classList?.contains("metis-hover-btn")
      ) {
        // keep briefly; hide on next move away
      }
    },
    true,
  );

  window.addEventListener(
    "scroll",
    () => {
      if (hoverImg) positionHoverBtn(hoverImg);
    },
    true,
  );
  window.addEventListener("resize", () => {
    if (hoverImg) positionHoverBtn(hoverImg);
  });

  hoverBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (hoverImg?.src) analyze(hoverImg.src);
  });

  // ---------- Message from context menu ----------
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "METIS_ANALYZE" && msg.imageUrl) {
      analyze(msg.imageUrl);
    }
  });

  // ---------- Overlay ----------
  let overlayEl = null;
  let activePort = null;

  function closeOverlay() {
    if (activePort) {
      try {
        activePort.disconnect();
      } catch {}
      activePort = null;
    }
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
  }

  function buildOverlay(imageUrl) {
    closeOverlay();
    const root = document.createElement("div");
    root.className = "metis-overlay";
    root.innerHTML = `
      <div class="metis-card" role="dialog" aria-label="Metis analysis">
        <div class="metis-header">
          <div class="metis-title">
            <span class="metis-logo">◎</span>
            <span>Metis</span>
            <span class="metis-model" data-role="model"></span>
          </div>
          <div class="metis-actions">
            <button class="metis-btn" data-role="stop" title="Stop">■</button>
            <button class="metis-btn" data-role="copy" title="Copy">⧉</button>
            <button class="metis-btn" data-role="close" title="Close">✕</button>
          </div>
        </div>
        <div class="metis-body">
          <div class="metis-preview">
            <img data-role="preview" alt="preview" />
          </div>
          <div class="metis-right">
            <div class="metis-prompt-row">
              <input data-role="prompt" placeholder="Ask something about this image…" />
              <button class="metis-btn metis-go" data-role="go" title="Run">▶</button>
            </div>
            <div class="metis-status" data-role="status">Starting…</div>
            <div class="metis-output" data-role="output"></div>
          </div>
        </div>
      </div>
    `;
    document.documentElement.appendChild(root);
    overlayEl = root;

    const $r = (role) => root.querySelector(`[data-role="${role}"]`);
    $r("preview").src = imageUrl;

    // Drag
    const card = root.querySelector(".metis-card");
    const header = root.querySelector(".metis-header");
    let drag = null;
    header.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      const r = card.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      card.style.position = "fixed";
      card.style.margin = 0;
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!drag) return;
      card.style.left = e.clientX - drag.dx + "px";
      card.style.top = e.clientY - drag.dy + "px";
      card.style.right = "auto";
      card.style.bottom = "auto";
    });
    window.addEventListener("mouseup", () => {
      drag = null;
    });

    $r("close").addEventListener("click", closeOverlay);
    $r("stop").addEventListener("click", () => {
      if (activePort) {
        try {
          activePort.disconnect();
        } catch {}
        activePort = null;
      }
      $r("status").textContent = "Stopped.";
    });
    $r("copy").addEventListener("click", async () => {
      const text = overlayEl?.__metisRaw || $r("output").innerText;
      try {
        await navigator.clipboard.writeText(text);
        $r("status").textContent = "Copied.";
      } catch {}
    });
    $r("go").addEventListener("click", () =>
      startStream(imageUrl, $r("prompt").value.trim()),
    );
    $r("prompt").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        startStream(imageUrl, $r("prompt").value.trim());
      }
    });

    return { root, $r };
  }

  async function analyze(imageUrl) {
    const { $r } = buildOverlay(imageUrl);
    // Set placeholder while waiting for actual model
    $r("model").textContent = "· (loading model…)";
    startStream(imageUrl, "", $r);
  }

  function startStream(imageUrl, promptOverride, $rOverride) {
    if (!overlayEl) return;
    const $r =
      $rOverride ||
      ((role) => overlayEl.querySelector(`[data-role="${role}"]`));
    $r("output").textContent = "";
    overlayEl.__metisRaw = "";
    $r("status").textContent = "Connecting…";
    $r("status").classList.remove("metis-err");

    if (activePort) {
      try {
        activePort.disconnect();
      } catch {}
      activePort = null;
    }

    const port = chrome.runtime.connect({ name: "metis-stream" });
    activePort = port;

    port.onMessage.addListener((msg) => {
      if (!overlayEl) return;
      if (msg.type === "model") {
        $r("model").textContent = msg.model ? "· " + msg.model : "· (no model)";
      } else if (msg.type === "status") {
        $r("status").textContent = msg.message;
      } else if (msg.type === "token") {
        $r("status").textContent = "Streaming…";
        overlayEl.__metisRaw = (overlayEl.__metisRaw || "") + msg.text;
        const out = $r("output");
        const nearBottom =
          out.scrollHeight - out.scrollTop - out.clientHeight < 40;
        out.innerHTML = renderMarkdown(overlayEl.__metisRaw);
        if (nearBottom) out.scrollTop = out.scrollHeight;
      } else if (msg.type === "error") {
        $r("status").textContent = "Error: " + msg.message;
        $r("status").classList.add("metis-err");
      } else if (msg.type === "done") {
        if (!$r("status").classList.contains("metis-err")) {
          $r("status").textContent = "Done.";
        }
      }
    });

    port.onDisconnect.addListener(() => {
      if (activePort === port) activePort = null;
    });

    port.postMessage({ type: "start", imageUrl, promptOverride });
  }
})();
