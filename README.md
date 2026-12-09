# Witness

A browser face check. A site adds one script tag, a person looks at the camera, and the result comes back to that site so their own server can send it to their API.

The guide is at [https://olamide-81.github.io/human-liveness-preview/docs/](https://olamide-81.github.io/human-liveness-preview/docs/).

```html
<script src="https://olamide-81.github.io/human-liveness-preview/witness.js"></script>
<script>
  var check = new Witness({
    referenceId: "user_123",
    metadata: { name: "Ada" },
    theme: {
      name: "Paxalpay",
      color: "#0B6E4F",
      font: "Paxalpay Sans",
      fontUrl: "https://paxalpay.example/font.woff2",
      logo: "https://paxalpay.example/logo.svg"
    },
    onSuccess: function (result) {
      fetch("https://their-api.example/liveness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result)
      });
    }
  });
  check.open();
</script>
```

Witness does not store the person and does not call their API. `theme` changes the name, accent color, font, and logo on the check. It is not part of the result. Each check shows a short secured code, and that same code comes back as `seal`.

## Run it on your machine

```bash
npm install
npm run dev
```

Open the site and start a check. Allow the camera, then follow the words on screen.

```bash
npm test
npm run lint
npm run build
```

The check logic and the face models live in `lib/` and `public/models`. The preview site is only the built demo. See [CONTRIBUTING.md](CONTRIBUTING.md).

The camera models in `public/models` come from [Human](https://www.npmjs.com/package/@vladmandic/human) 3.3.6 (MIT).
