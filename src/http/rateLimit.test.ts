import { expect, test } from "bun:test";
import { RateLimiter } from "./rateLimit";

const limiter = (maxKeys?: number) => {
  let time = 0;
  const rateLimiter = new RateLimiter({ limit: 2, windowMs: 60_000, maxKeys, now: () => time });
  return { rateLimiter, tick: (ms: number) => (time += ms) };
};

test("allows the limit and then returns the seconds until the window ends", () => {
  const { rateLimiter, tick } = limiter();
  expect(rateLimiter.take("a")).toBeUndefined();
  expect(rateLimiter.take("a")).toBeUndefined();
  tick(30_500);
  expect(rateLimiter.take("a")).toBe(30);
});

test("counts each key on its own", () => {
  const { rateLimiter } = limiter();
  rateLimiter.take("a");
  rateLimiter.take("a");
  expect(rateLimiter.take("b")).toBeUndefined();
});

test("starts a new window when the old one has ended", () => {
  const { rateLimiter, tick } = limiter();
  rateLimiter.take("a");
  rateLimiter.take("a");
  tick(60_000);
  expect(rateLimiter.take("a")).toBeUndefined();
});

test("forgets the oldest key when it remembers too many", () => {
  const { rateLimiter } = limiter(2);
  rateLimiter.take("a");
  rateLimiter.take("a");
  rateLimiter.take("b");
  rateLimiter.take("c");
  expect(rateLimiter.take("a")).toBeUndefined();
});
