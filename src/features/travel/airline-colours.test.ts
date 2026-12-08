import { expect, it } from "vitest";
import { airlineColours } from "./airline-colours";

it("uses distinct palettes for the airlines currently shown in Travel", () => {
  expect(airlineColours("Singapore Airlines", "SQ 424").accent).toBe("#ffce71");
  expect(airlineColours("IndiGo", "6E-6359").gradient).toContain("#233fbd");
  expect(airlineColours("IndiGo", "6E 6359")).not.toEqual(
    airlineColours("Singapore Airlines", "SQ 424"),
  );
});

it("prefers the operating airline name, falls back to the flight code, and keeps Atlas colours for unknown airlines", () => {
  expect(airlineColours("Singapore Air", "AI 100")).toEqual(
    airlineColours("", "sq–424"),
  );
  expect(airlineColours("Unknown", "ZZ 12").gradient).toContain("#4e3480");
});
