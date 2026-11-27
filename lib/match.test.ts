import assert from "node:assert/strict";
import test from "node:test";
import { faceSimilarity, largestFace, samePerson } from "./match.ts";

test("identical descriptors are a perfect match", () => {
  const descriptor = Array.from({ length: 512 }, (_, index) => (index % 9) - 4);
  assert.equal(faceSimilarity(descriptor, descriptor), 1);
  assert.equal(samePerson(1), true);
});

test("cosine similarity is the angle between the descriptors", () => {
  const left = Array.from({ length: 512 }, () => 0);
  const right = Array.from({ length: 512 }, () => 0);
  left[0] = 1;
  right[1] = 1;
  assert.equal(faceSimilarity(left, right), 0);
  assert.equal(samePerson(0), false);
});

test("the match line follows the percentage on screen", () => {
  assert.equal(samePerson(0.4), true);
  assert.equal(samePerson(0.55), true);
  assert.equal(samePerson(0.39), false);
  assert.equal(samePerson(0.08), false);
  assert.equal(samePerson(null), false);
});

test("descriptors of the wrong length cannot be compared", () => {
  const descriptor = Array.from({ length: 512 }, () => 0.2);
  assert.equal(faceSimilarity(descriptor, descriptor.slice(0, 64)), null);
  assert.equal(faceSimilarity([Number.NaN], [0]), null);
});

test("the largest face on an ID is the one that is compared", () => {
  const faces = [
    { id: "ghost", boxRaw: [0.7, 0.1, 0.12, 0.16] as [number, number, number, number] },
    { id: "portrait", boxRaw: [0.08, 0.18, 0.34, 0.48] as [number, number, number, number] },
    { id: "blank" },
  ];
  assert.equal(largestFace(faces)?.id, "portrait");
});

test("no face box means there is nothing to compare", () => {
  assert.equal(
    largestFace([{}, { boxRaw: [0, 0, 0, 0.4] as [number, number, number, number] }]),
    null,
  );
});
