# Contributing

Witness is a browser liveness check. The models and the check logic live in `lib/` and `public/models`. The site at https://olamide-81.github.io/human-liveness-preview/ is only the built demo.

The default check uses [Human](https://github.com/vladmandic/human), which is MIT. Keep that path on an MIT stack. Do not add a differently licensed model to the files a site loads by default.

To try a change:

1. `npm install`
2. `npm run dev`
3. Open the home page and start a check.

`npm test` covers the step logic. A change to the camera loop should be tried in a browser, including a narrow window, because phones open the check in its own window and send the result back to the page that opened it.
