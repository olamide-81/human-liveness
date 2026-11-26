import assert from "node:assert/strict";
import test from "node:test";
import {
  descriptorSimilarity,
  largestFace,
  samePerson,
} from "./match.ts";

test("identical descriptors are a perfect match", () => {
  const descriptor = Array.from({ length: 1024 }, (_, index) => (index % 9) / 8);
  assert.equal(descriptorSimilarity(descriptor, descriptor), 1);
  assert.equal(samePerson(1), true);
});

test("maps euclidean distance onto Human's similarity scale", () => {
  const left = Array.from({ length: 64 }, () => 0);
  const right = Array.from({ length: 64 }, () => 1);
  assert.equal(descriptorSimilarity(left, right), 0.67);
  assert.equal(descriptorSimilarity(right, left), 0.67);
});

test("descriptors that are far apart are not the same person", () => {
  const left = Array.from({ length: 1024 }, () => 0);
  const right = Array.from({ length: 1024 }, () => 1);
  const score = descriptorSimilarity(left, right);
  assert.equal(score, 0);
  assert.equal(samePerson(score), false);
});

test("the match line sits between a weak same-person score and a different person", () => {
  assert.equal(samePerson(0.32), true);
  assert.equal(samePerson(0.31), false);
  assert.equal(samePerson(null), false);
});

test("descriptors of different lengths cannot be compared", () => {
  const descriptor = Array.from({ length: 64 }, () => 0.2);
  assert.equal(descriptorSimilarity(descriptor, descriptor.slice(0, 63)), null);
  assert.equal(descriptorSimilarity([Number.NaN], [0]), null);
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
  assert.equal(largestFace([{}, { boxRaw: [0, 0, 0, 0.4] as [number, number, number, number] }]), null);
});
