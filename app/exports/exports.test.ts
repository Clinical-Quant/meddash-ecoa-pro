// Tests for the Meddash eCOA Pro data exports (S7).
//
// Run with Node 24 (built-in test runner, TypeScript type stripping, no
// dependencies to install):
//
//   node --test app/exports/exports.test.ts
//
// The records under test are demo-data/demo-responses.json: twelve
// completed responses of the demo study, produced by running the real S3
// patient flow and the real S4 ClinRO flow. Every expected figure below
// was computed by hand from the instrument definitions:
//
// - Diary symptom total = pain + interference + fatigue + reversed sleep
//   (sleep reversed on 0-4). Response 001: 6 + 2 + 3 + (4 - 1) = 14, pain
//   mean (6 + 2) / 2 = 4. Response 002 has pain 0, so the pain branch
//   stays hidden: 0 + 1 + (4 - 3) = 2 over the three visible items.
// - ClinRO response 010: mobility (2 + 3) / 2 = 2.5, self-care
//   (3 + 4) / 2 = 3.5, communication (4 + 3) / 2 = 3.5, total 19.
// - Long and QS row counts: the twelve records hold 71 answers in total
//   (7 + 3 + 6 + 5 + 6 + 5 + 7 + 5 + 5 diary answers, then 7 + 8 + 7
//   ClinRO answers - the mobility aid item appears only in response 011,
//   where mobility is 1 and the branch shows it).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ETMF_HEADER,
  FLAT_HEADER,
  LONG_HEADER,
  QS_HEADER,
  toEtmfIndexCsv,
  toFlatCsv,
  toLongCsv,
  toSdtmQsCsv,
  toTestCd,
} from "./exports.ts";
import type { EtmfArtefact, ExportContext } from "./exports.ts";
import type { ResponseRecord } from "../patient/session.ts";
import type { InstrumentDefinition } from "../engine/types.ts";

/** Minimal RFC 4180 parser: enough to read back what csv.ts writes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

interface DemoData {
  study: { id: string; protocolNumber: string };
  sites: { id: string; siteNumber: string }[];
  subjects: { id: string; siteId: string; subjectCode: string }[];
  visits: { id: string; name: string }[];
  instrumentVersions: {
    id: string;
    instrumentId: string;
    name: string;
    type: InstrumentDefinition["type"];
    versionNumber: number;
    language: string;
    definitionFile: string;
  }[];
  responses: ResponseRecord[];
}

function loadDemo(): DemoData {
  const url = new URL("../../demo-data/demo-responses.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as DemoData;
}

function loadDefinition(file: string): InstrumentDefinition {
  const url = new URL(`../../demo-data/${file}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as InstrumentDefinition;
}

function buildContext(demo: DemoData): ExportContext {
  const siteNumber = new Map(demo.sites.map((s) => [s.id, s.siteNumber]));
  const subjects: ExportContext["subjects"] = {};
  for (const s of demo.subjects) {
    subjects[s.id] = {
      subjectCode: s.subjectCode,
      siteNumber: siteNumber.get(s.siteId) ?? "",
    };
  }
  const instrumentVersions: ExportContext["instrumentVersions"] = {};
  for (const v of demo.instrumentVersions) {
    instrumentVersions[v.id] = {
      instrumentId: v.instrumentId,
      name: v.name,
      type: v.type,
      versionNumber: v.versionNumber,
      language: v.language,
      definition: loadDefinition(v.definitionFile),
    };
  }
  const visits: ExportContext["visits"] = {};
  for (const v of demo.visits) visits[v.id] = { name: v.name };
  return {
    studyId: demo.study.protocolNumber,
    subjects,
    instrumentVersions,
    visits,
  };
}

const demo = loadDemo();
const context = buildContext(demo);
const records = demo.responses;

function byHeader(rows: string[][]): Record<string, string>[] {
  const [header, ...data] = rows;
  return data.map((row) =>
    Object.fromEntries(header.map((h, i) => [h, row[i] ?? ""])),
  );
}

test("demo study fixture is complete: 2 sites, 5 subjects, 12 responses", () => {
  assert.equal(demo.sites.length, 2);
  assert.equal(demo.subjects.length, 5);
  assert.equal(records.length, 12);
  assert.ok(records.every((r) => r.status === "submitted"));
});

test("flat export: header carries one column per scoring rule, 12 rows", () => {
  const rows = parseCsv(toFlatCsv(records, context));
  assert.deepEqual(rows[0], [
    ...FLAT_HEADER,
    "score_symptom_total",
    "score_pain_mean",
    "score_mobility_domain",
    "score_self_care_domain",
    "score_communication_domain",
    "score_functioning_total",
  ]);
  assert.equal(rows.length, 13);
  const data = byHeader(rows);
  const first = data.find((r) => r.response_id === "response-demo-001");
  assert.ok(first);
  assert.equal(first.subject_code, "101-001");
  assert.equal(first.site_number, "101");
  assert.equal(first.instrument, "Daily Symptom Diary (Demo)");
  assert.equal(first.visit, "Daily Diary");
  assert.equal(first.submitted_by_role, "patient");
  assert.equal(first.submitted_at, "2026-11-02T20:15:00.000Z");
  assert.equal(first.score, "14");
  assert.equal(first.score_symptom_total, "14");
  assert.equal(first.score_pain_mean, "4");
  assert.equal(first.score_functioning_total, "");
  const clinro = data.find((r) => r.response_id === "response-demo-010");
  assert.ok(clinro);
  assert.equal(clinro.submitted_by_role, "clinician");
  assert.equal(clinro.visit, "Week 4");
  assert.equal(clinro.score, "2.5");
  assert.equal(clinro.score_mobility_domain, "2.5");
  assert.equal(clinro.score_self_care_domain, "3.5");
  assert.equal(clinro.score_communication_domain, "3.5");
  assert.equal(clinro.score_functioning_total, "19");
  assert.equal(clinro.score_symptom_total, "");
});

test("long export: one row per answer, 71 rows, labels and item scores resolved", () => {
  const rows = parseCsv(toLongCsv(records, context));
  assert.deepEqual(rows[0], LONG_HEADER);
  assert.equal(rows.length, 72);
  const data = byHeader(rows);
  const sleep = data.find(
    (r) => r.response_id === "response-demo-001" && r.item_id === "sleep_quality",
  );
  assert.ok(sleep);
  assert.equal(sleep.answer_value, "poor");
  assert.equal(sleep.answer_label, "Poor");
  assert.equal(sleep.item_score, "1");
  const locations = data.find(
    (r) => r.response_id === "response-demo-001" && r.item_id === "pain_location",
  );
  assert.ok(locations);
  assert.equal(locations.answer_value, "back; leg");
  assert.equal(locations.answer_label, "Back; Leg");
  const note = data.find(
    (r) => r.response_id === "response-demo-007" && r.item_id === "day_note",
  );
  assert.ok(note);
  assert.equal(note.answer_value, "A hard day, but managed the walk.");
  assert.equal(note.item_score, "");
  // The pain branch stays hidden at pain 0: response 002 has no
  // pain_interference row at all.
  assert.equal(
    data.filter((r) => r.response_id === "response-demo-002").length,
    3,
  );
});

test("QSTESTCD derivation: uppercase, alphanumerics only, 8 characters", () => {
  assert.equal(toTestCd("pain_now"), "PAINNOW");
  assert.equal(toTestCd("pain_interference"), "PAININTE");
  assert.equal(toTestCd("pain_location"), "PAINLOCA");
  assert.equal(toTestCd("mobility_aid"), "MOBILITY");
  assert.equal(toTestCd("sleep_quality"), "SLEEPQUA");
});

test("QS export: SDTM-shaped rows, sequence per subject and category, drafts excluded", () => {
  const rows = parseCsv(toSdtmQsCsv(records, context));
  assert.deepEqual(rows[0], QS_HEADER);
  assert.equal(rows.length, 72);
  const data = byHeader(rows);
  const sleep = data.find(
    (r) => r.USUBJID === "DEMO-101-101-001" && r.QSTESTCD === "SLEEPQUA" && r.QSSEQ === "5",
  );
  assert.ok(sleep);
  assert.equal(sleep.STUDYID, "DEMO-101");
  assert.equal(sleep.DOMAIN, "QS");
  assert.equal(sleep.QSCAT, "Daily Symptom Diary (Demo)");
  assert.equal(sleep.QSTEST, "How well did you sleep last night?");
  assert.equal(sleep.QSORRES, "Poor");
  assert.equal(sleep.QSSTRESC, "1");
  assert.equal(sleep.VISIT, "Daily Diary");
  assert.equal(sleep.QSDTC, "2026-11-02T20:15:00.000Z");
  // The diary sequence continues across the subject's diary days:
  // response 001 fills 1-7, response 003 fills 8-13, sleep is its 5th item.
  const dayTwoSleep = data.find(
    (r) => r.USUBJID === "DEMO-101-101-001" && r.QSTESTCD === "SLEEPQUA" && r.QSSEQ === "12",
  );
  assert.ok(dayTwoSleep);
  assert.equal(dayTwoSleep.QSDTC, "2026-11-03T20:10:00.000Z");
  assert.equal(dayTwoSleep.QSORRES, "Fair");
  // Note: "mobility" and "mobility_aid" both derive to MOBILITY - a real
  // collision of derived codes, documented in docs/data-exports.md. The
  // mobility aid row is the one whose result is the aid itself.
  const aid = data.find(
    (r) =>
      r.USUBJID === "DEMO-101-101-002" &&
      r.QSTESTCD === "MOBILITY" &&
      r.QSORRES === "Walker",
  );
  assert.ok(aid);
  assert.equal(aid.QSTEST, "Mobility aid used during this assessment");
  assert.equal(aid.QSORRES, "Walker");
  assert.equal(aid.QSSTRESC, "2");
  // A draft record is not transfer data: the QS export ignores it while
  // the flat export carries it with its status.
  const draft: ResponseRecord = {
    ...records[0],
    id: "response-demo-draft",
    status: "draft",
    submittedAt: null,
  };
  assert.equal(parseCsv(toSdtmQsCsv([...records, draft], context)).length, 72);
  assert.equal(parseCsv(toFlatCsv([...records, draft], context)).length, 14);
});

test("eTMF index export: zone, section, artefact, version, date, location", () => {
  const artefacts: EtmfArtefact[] = [
    { zone: "01 Trial Management", section: "01.01 Trial Master File Plan", artefact: "Demo study overview", version: "1.0", date: "2026-12-06", location: "demo-data/demo-study.md" },
    { zone: "05 Data Management", section: "05.01 Data Management Plan", artefact: "Data model", version: "1.0", date: "2026-12-06", location: "docs/data-model.md" },
    { zone: "05 Data Management", section: "05.04 Data Transfers", artefact: "Data exports (flat CSV, long CSV, QS CSV)", version: "1.0", date: "2026-12-06", location: "app/exports/exports.ts" },
    { zone: "08 Study Conduct", section: "08.03 System Validation", artefact: "UAT execution log", version: "1.0", date: "2026-12-06", location: "uat/execution-log.md" },
    { zone: "08 Study Conduct", section: "08.05 Device Management", artefact: "Device provisioning SOP", version: "1.0", date: "2026-12-06", location: "sop/device-provisioning.md" },
    { zone: "05 Data Management", section: "05.04 Data Transfers", artefact: "Demo response records", version: "1.0", date: "2026-12-06", location: "demo-data/demo-responses.json" },
  ];
  const rows = parseCsv(toEtmfIndexCsv(artefacts));
  assert.deepEqual(rows[0], ETMF_HEADER);
  assert.equal(rows.length, 7);
  const data = byHeader(rows);
  assert.equal(data[2].zone, "05 Data Management");
  assert.equal(data[2].artefact, "Data exports (flat CSV, long CSV, QS CSV)");
  assert.equal(data[3].artefact, "UAT execution log");
  assert.equal(data[3].location, "uat/execution-log.md");
});
