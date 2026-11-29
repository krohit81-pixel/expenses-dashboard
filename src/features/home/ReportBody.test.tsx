import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ReportBody } from "./ReportBody";

it("formats priorities as headed lists with separate details and highlighted deadlines", () => {
  const html = renderToStaticMarkup(
    createElement(ReportBody, {
      report:
        "Atlas records\nUpcoming\n1. Doctor’s appointment\n29 Nov 2026 · 10:00 IST\n\nInbox review\nAction required\n2. School form\nDeadline: 3 December 2026",
    }),
  );
  expect(html).toMatch(/<h4[^>]*>Atlas records<\/h4>/);
  expect(html).toMatch(/<h5[^>]*>Action required<\/h5>/);
  expect(html).toMatch(/<strong[^>]*>Doctor’s appointment<\/strong>/);
  expect(html).toMatch(/<strong[^>]*>3 December 2026<\/strong>/);
  expect(html.match(/<li /g)).toHaveLength(2);
});

it("formats saved school headings and bullets while treating report markup as plain text", () => {
  const html = renderToStaticMarkup(
    createElement(ReportBody, {
      school: true,
      report:
        "Period: 28 Nov – 29 Nov\n\nActions for parents\n• **Return the form** by Friday [Yahoo #1]\n• <script>alert(1)</script>",
    }),
  );
  expect(html).toMatch(/<h3[^>]*>Actions for parents<\/h3>/);
  expect(html).toMatch(/<strong[^>]*>Return the form<\/strong>/);
  expect(html).toContain("[Yahoo #1]");
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<script>");
});
