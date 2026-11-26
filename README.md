# Witness

A sample face check you can open and share. A person adds a photo of an ID, then looks at the camera, blinks, and turns their head. The page compares the live face with the face on the ID and shows both photos and three scores. Nothing is sent to a server.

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

1. Add a photo of their ID that shows the printed face
2. Look straight at the camera
3. Blink once, slowly
4. Turn their head left
5. Turn their head right
6. Look straight and hold still

The two camera scores need to be at least 50%. The ID match needs to be at least 32%. That line is where this face model separates one person from another.

The face models in `public/models` come from [Human](https://www.npmjs.com/package/@vladmandic/human) 3.3.6 (MIT). `faceres.json` is the model that compares the two faces.
