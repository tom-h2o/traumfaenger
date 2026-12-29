import { describe, expect, it } from "vitest";
import { destination } from "@/lib/client/destination";

const APP = "https://traum.example";

describe("destination", () => {
  it("goes back to the page asked for, with everything behind it", () => {
    expect(destination("/traum?id=a&x=1#b", APP)).toBe(`${APP}/traum?id=a&x=1#b`);
  });

  it.each([null, "", "https://boese.example/", "//boese.example", "/\\boese.example", "/\t/boese.example", "javascript:alert(1)"])(
    "goes to the start page for %j",
    (wanted) => expect(destination(wanted, APP)).toBe(`${APP}/`),
  );

  it("never leaves the app, however the address is read a second time", () => {
    // Its path begins with two slashes once it is cleaned up, which alone would name another host.
    const target = destination("/.//boese.example", APP);
    expect(new URL(target, APP).origin).toBe(APP);
  });
});
