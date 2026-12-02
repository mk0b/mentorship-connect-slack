import { describe, expect, it } from "vitest";
import { canDeliverToPair, isDaytime, localHour } from "../src/lib/time";
import { formatResources, mergeResources, resourceLines } from "../src/lib/resources";

// 2027-01-15 15:00 UTC = 10:00 New York (EST), 07:00 Los Angeles, 15:00 London, 23:00 Singapore.
const t = new Date("2027-01-15T15:00:00Z");

describe("timezone-aware delivery", () => {
  it("reads the local hour in an IANA zone", () => {
    expect(localHour(t, "America/New_York")).toBe(10);
    expect(localHour(t, "Asia/Singapore")).toBe(23);
    expect(localHour(t, "Not/AZone")).toBe(t.getHours()); // bad zone → process TZ
  });

  it("treats 10:00–16:59 local as daytime", () => {
    expect(isDaytime(t, "America/New_York")).toBe(true); // 10:00
    expect(isDaytime(t, "America/Los_Angeles")).toBe(false); // 07:00
    expect(isDaytime(new Date("2027-01-15T22:00:00Z"), "America/New_York")).toBe(false); // 17:00
  });

  it("delivers to a pair only when it's daytime for both (when their days overlap)", () => {
    expect(canDeliverToPair(t, "America/New_York", "Europe/London")).toBe(true); // 10:00 & 15:00
    expect(canDeliverToPair(t, "America/New_York", "America/Los_Angeles")).toBe(false); // LA still 07:00
    expect(canDeliverToPair(new Date("2027-01-15T18:00:00Z"), "America/New_York", "America/Los_Angeles")).toBe(true); // 13:00 & 10:00
  });

  it("falls back to the mentee's daytime when the partners' days never overlap", () => {
    // New York vs Singapore are 13h apart. At 15:00Z the mentee (NY) is at 10:00 → deliver.
    expect(canDeliverToPair(t, "Asia/Singapore", "America/New_York")).toBe(true);
    // Swap roles: mentee in Singapore is at 23:00 → wait.
    expect(canDeliverToPair(t, "America/New_York", "Asia/Singapore")).toBe(false);
  });
});

describe("session resources", () => {
  it("splits, trims, strips bullets and de-duplicates", () => {
    expect(resourceLines("- https://a.dev\n\n• Book: X\n  https://a.dev  \n1. Video: Y")).toEqual(["https://a.dev", "Book: X", "Video: Y"]);
  });

  it("merges typed resources with the saved toolkit", () => {
    expect(mergeResources("https://a.dev", "https://a.dev\nBook: Z")).toBe("https://a.dev\nBook: Z");
    expect(mergeResources("", null)).toBe("");
  });

  it("formats a Slack bullet list", () => {
    expect(formatResources("https://a.dev\nBook: Z")).toBe("• https://a.dev\n• Book: Z");
  });
});
