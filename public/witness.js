/* Witness loader. A site adds this file, then opens the face check in a window. */
(function () {
  var SOURCE = "witness";

  function Witness(options) {
    this.opts = options || {};
    this.overlay = null;
    this.frame = null;
    this.closed = false;
    this._onMessage = this._onMessage.bind(this);
  }

  Witness.prototype.open = function () {
    if (this.overlay) return;
    this.closed = false;

    var reference = this.opts.referenceId || "";
    var params = new URLSearchParams();
    if (reference) params.set("reference", reference);
    var root = siteRoot();
    var narrow = window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
    if (narrow) {
      window.location.assign(root + "/embed/?" + params.toString());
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
    frame.src = root + "/embed/?" + params.toString();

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
    this.overlay = null;
    this.frame = null;
    document.body.style.overflow = "";
    if (typeof this.opts.onClose === "function") this.opts.onClose();
  };

  Witness.prototype._onMessage = function (event) {
    if (event.origin !== window.location.origin) return;
    if (!this.frame || event.source !== this.frame.contentWindow) return;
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

  function siteRoot() {
    var scripts = document.getElementsByTagName("script");
    for (var i = scripts.length - 1; i >= 0; i--) {
      var src = scripts[i].getAttribute("src") || "";
      var at = src.indexOf("/witness.js");
      if (at !== -1) return src.slice(0, at);
    }
    return "";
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

  window.Witness = Witness;
})();
