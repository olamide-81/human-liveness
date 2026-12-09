# @olamide-81/witness

A thin loader for the Witness liveness check. The face models stay on the hosted site. This package does not include them.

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

The same constructor can be imported. It opens the public preview unless you pass `endpoint` for a site where you host the static files yourself.

```js
import Witness from "@olamide-81/witness";

const check = new Witness({
  referenceId: "user_123",
  metadata: { name: "Ada" },
  onSuccess(result) {
    // Send result to your own server. The check does not call your API.
  }
});
check.open();
```

`onSuccess` receives `referenceId`, the `metadata` you passed in, the liveness verdict, and `seal`, the short code shown on the check. Your server is the only place that should call your API. `theme` is shown on the check and is not part of the result.

The full guide is at https://olamide-81.github.io/human-liveness-preview/docs/
