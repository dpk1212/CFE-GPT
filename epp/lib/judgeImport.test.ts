import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJudgeSpreadsheet, splitCsvLine } from "./judgeImport.ts";

test("parses email/name/password headers in any order", () => {
  const parsed = parseJudgeSpreadsheet(`Name,Email,Temporary Password
Ada Judge,ada@example.com,TempPass12
,ben@example.com,
`);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].email, "ada@example.com");
  assert.equal(parsed.rows[0].name, "Ada Judge");
  assert.equal(parsed.rows[0].password, "TempPass12");
  assert.equal(parsed.rows[1].email, "ben@example.com");
  assert.equal(parsed.rows[1].password, "");
});

test("accepts a headerless list of emails", () => {
  const parsed = parseJudgeSpreadsheet(`ada@example.com
ben@example.com,Ben Judge
`);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].email, "ada@example.com");
  assert.equal(parsed.rows[1].name, "Ben Judge");
});

test("keeps commas inside quoted cells", () => {
  assert.deepEqual(splitCsvLine('"Judge, Ada",ada@example.com'), ["Judge, Ada", "ada@example.com"]);
});

test("rejects short passwords and bad emails", () => {
  const parsed = parseJudgeSpreadsheet(`email,password
not-an-email,TempPass12
ok@example.com,short
`);
  assert.equal(parsed.rows.length, 0);
  assert.equal(parsed.errors.length, 2);
});
