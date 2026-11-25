# Witness

A sample face check you can open and share. A person looks at the camera, blinks, and turns their head. The page shows a photo and two scores. Nothing is uploaded.

It is good at stopping a still photo. A video of a face, played on another phone, can still get through.

## Run it on your machine

```bash
npm install
npm run dev
```

Open the site and choose **Verify with camera**. Allow the camera, then follow the words on screen.

```bash
npm test
npm run lint
npm run build
npm start
```

## What the person does

1. Look straight at the camera
2. Blink once, slowly
3. Turn their head left
4. Turn their head right
5. Look straight and hold still

Both scores need to be at least 50% after the movements.

The face models in `public/models` come from [Human](https://www.npmjs.com/package/@vladmandic/human) 3.3.6 (MIT).
