import { describe, it, expect } from "vitest";
import { reportProviders } from "./report-providers";
describe("scheduled mailbox selection", () => {
  it("defaults to requiring both mailboxes", () =>
    expect(reportProviders()).toEqual(["gmail", "yahoo"]));
  it("supports an explicit Yahoo-only first rollout", () =>
    expect(reportProviders("yahoo")).toEqual(["yahoo"]));
  it("normalizes duplicate selections", () =>
    expect(reportProviders(" YAHOO ; gmail;yahoo")).toEqual([
      "yahoo",
      "gmail",
    ]));
  it("rejects empty or unknown selections", () => {
    for (const value of [";", "all", "outlook"])
      expect(() => reportProviders(value)).toThrow();
  });
});
