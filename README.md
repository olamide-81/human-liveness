# Witness

Witness is a small browser window for a face check. A person looks at the camera, blinks, and turns their head. The page gets a yes or no, a photo, and two scores.

The check runs on the person's device with [Human](https://www.npmjs.com/package/@vladmandic/human). Nothing is uploaded by this demo.

It is good at stopping a still photo. It is not yet as strict as a bank check that also runs on a server. A video of a face, played on another phone, can still get through.

## Run it

```bash
npm install
npm run dev
```

Open the site and choose **Verify with camera**. Allow the camera, then follow the words on screen.

```bash
npm test
npm run lint
```

## Add it to a page

```html
<script src="/witness.js"></script>
<script>
  const witness = new Witness({
    referenceId: "user-1234567890",
    onSuccess(result) { console.log(result); },
    onError(error) { console.log(error); },
    onClose() { console.log("closed"); },
  });

  document.querySelector("#verify").onclick = () => witness.open();
</script>
```

`referenceId` should be at least 10 characters so you can match the result to the right person.

`onSuccess` means the movements were completed and the scores passed. The photo is a data URL. Send it to your own server if you need to keep it. Do not trust the browser result alone once this is used for a real account.

## What the person does

1. Look straight at the camera
2. Blink once, slowly
3. Turn their head left
4. Turn their head right
5. Look straight and hold still

During the last step, Witness reads two scores from Human:

- **Looks like a real face** — not a print or an obvious screen
- **Looks like a live camera** — not an obvious recording

Both need to be at least 50% after the movements.

## Models

The face models in `public/models` come from Human 3.3.6 (MIT). They are face detection, face mesh, iris, anti-spoof, and liveness.
