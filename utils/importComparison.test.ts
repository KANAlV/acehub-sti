import assert from "node:assert/strict";
import test from "node:test";
import {
  areImportStringSetsEqual,
  areImportValuesEqual,
  normalizeImportKey,
} from "./importComparison.ts";

test("import comparison treats reordered JSON keys and numeric values as unchanged", () => {
  const existing = { students: { "1": 45, "2": 30 }, program_name: "BSIT" };
  const uploaded = { program_name: "BSIT", students: { "2": "30", "1": 45 } };

  assert.equal(areImportValuesEqual(existing, uploaded), true);
});

test("import comparison detects a changed student count", () => {
  assert.equal(
    areImportValuesEqual({ students: { "1": 45 } }, { students: { "1": 68 } }),
    false,
  );
});

test("import keys and unordered qualification lists are normalized", () => {
  assert.equal(normalizeImportKey(" BSIT "), "bsit");
  assert.equal(
    areImportStringSetsEqual(["BSIT", "BSHM"], [" bshm ", "bsit"]),
    true,
  );
  assert.equal(
    areImportStringSetsEqual(["BSIT", "BSHM"], ["BSIT", "BSCS"]),
    false,
  );
});
