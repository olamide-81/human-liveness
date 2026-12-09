/* Witness loader. A site adds this file, then opens the face check in a window. */
(function () {
  var SOURCE = "witness";

  function Witness(options) {
    this.opts = options || {};
    this.overlay = null;
    this.frame = null;
    this.popup = null;
    this.embedOrigin = "";
    this.closed = false;
    this._onMessage = this._onMessage.bind(this);
  }

  Witness.prototype.open = function () {
    if (this.overlay || (this.popup && !this.popup.closed)) return;
    this.closed = false;

    var root = endpoint(this.opts);
    var params = new URLSearchParams();
    var reference = this.opts.referenceId || "";
    if (reference) params.set("reference", reference);
    var metadata = this.opts.metadata;
    if (metadata && typeof metadata === "object") {
      var encoded = JSON.stringify(metadata);
      if (encoded.length <= 1500) params.set("metadata", encoded);
    }
    var theme = themeParam(this.opts.theme);
    if (theme) params.set("theme", theme);
    params.set("host", window.location.origin);

    var url = root + "/embed/?" + params.toString();
    this.embedOrigin = originOf(root);
    var narrow = window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
    if (narrow) {
      var popup = window.open(url, "witness-check", "popup,width=420,height=760");
      if (!popup) {
        if (typeof this.opts.onError === "function") {
          this.opts.onError({
            message: "Allow pop-ups so the face check can open on this phone.",
          });
        }
        return;
      }
      this.popup = popup;
      window.addEventListener("message", this._onMessage);
      return;
    }

    ensureStyle();

    var overlay = document.createElement("div");
    overlay.setAttribute("data-witness-overlay", "");

    var frame = document.createElement("iframe");
    frame.setAttribute("data-witness-frame", "");
    frame.title = "Confirm you are a real person";
    frame.allow = "camera";
    frame.setAttribute("allowfullscreen", "");
    frame.src = url;

    overlay.appendChild(frame);
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";

    this.overlay = overlay;
    this.frame = frame;
    window.addEventListener("message", this._onMessage);
  };

  Witness.prototype.close = function () {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener("message", this._onMessage);
    if (this.overlay && this.overlay.parentNode) {
      this.overlay.parentNode.removeChild(this.overlay);
    }
    if (this.popup && !this.popup.closed) this.popup.close();
    this.overlay = null;
    this.frame = null;
    this.popup = null;
    document.body.style.overflow = "";
    if (typeof this.opts.onClose === "function") this.opts.onClose();
  };

  Witness.prototype._onMessage = function (event) {
    if (!this.embedOrigin || event.origin !== this.embedOrigin) return;
    var fromFrame = this.frame && event.source === this.frame.contentWindow;
    var fromPopup = this.popup && event.source === this.popup;
    if (!fromFrame && !fromPopup) return;
    var data = event.data;
    if (!data || data.source !== SOURCE) return;
    if (data.type === "success" && typeof this.opts.onSuccess === "function") {
      this.opts.onSuccess(data.result);
    }
    if (data.type === "error" && typeof this.opts.onError === "function") {
      this.opts.onError(data.error);
    }
    if (data.type === "close") this.close();
  };

  function themeParam(theme) {
    if (!theme || typeof theme !== "object") return "";
    var clean = {};
    if (typeof theme.name === "string") {
      var name = theme.name.trim().slice(0, 40);
      if (name) clean.name = name;
    }
    if (typeof theme.color === "string" && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(theme.color)) {
      clean.color = theme.color;
    }
    if (typeof theme.font === "string") {
      var font = theme.font.trim().slice(0, 40);
      if (/^[A-Za-z0-9][A-Za-z0-9 .'-]*$/.test(font)) clean.font = font;
    }
    if (typeof theme.fontUrl === "string") {
      var fontUrl = fontFile(theme.fontUrl);
      if (fontUrl) clean.fontUrl = fontUrl;
    }
    if (typeof theme.logo === "string") {
      try {
        var logo = new URL(theme.logo);
        if (logo.protocol === "https:") clean.logo = logo.href;
      } catch (e) {
        /* A logo that is not an https address is ignored. */
      }
    }
    if (clean.fontUrl && !clean.font) clean.font = "HostBrand";
    if (!clean.name && !clean.color && !clean.logo && !clean.font) return "";
    var encoded = JSON.stringify(clean);
    return encoded.length <= 1500 ? encoded : "";
  }

  function fontFile(value) {
    try {
      var url = new URL(value);
      if (url.protocol !== "https:") return "";
      if (!/\.(woff2|woff|ttf|otf)$/i.test(url.pathname)) return "";
      return url.href;
    } catch (e) {
      return "";
    }
  }

  function endpoint(opts) {
    if (opts && opts.endpoint) return String(opts.endpoint).replace(/\/$/, "");
    var root = siteRoot();
    if (root === null) return "https://olamide-81.github.io/human-liveness-preview";
    return root;
  }

  function originOf(root) {
    if (!root) return window.location.origin;
    try {
      return new URL(root, window.location.href).origin;
    } catch (e) {
      return window.location.origin;
    }
  }

  function siteRoot() {
    var scripts = document.getElementsByTagName("script");
    for (var i = scripts.length - 1; i >= 0; i--) {
      var src = scripts[i].getAttribute("src") || "";
      var at = src.indexOf("/witness.js");
      if (at !== -1) return src.slice(0, at);
    }
    return null;
  }

  function ensureStyle() {
    if (document.getElementById("witness-style")) return;
    var style = document.createElement("style");
    style.id = "witness-style";
    style.textContent = [
      "[data-witness-overlay]{position:fixed;inset:0;z-index:2147483000;background:rgba(22,18,14,.62);display:flex;align-items:center;justify-content:center;padding:24px;}",
      "[data-witness-frame]{width:min(400px,100%);height:min(740px,100%);border:0;border-radius:28px;background:#f6f3ec;}",
      "@media (max-width:640px){[data-witness-overlay]{padding:0}[data-witness-frame]{width:100%;height:100%;border-radius:0}}",
    ].join("");
    document.head.appendChild(style);
  }

  if (typeof window !== "undefined") window.Witness = Witness;
  if (typeof module !== "undefined" && module.exports) module.exports = Witness;
})();
