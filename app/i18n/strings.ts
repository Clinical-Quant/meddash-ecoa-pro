// String extraction for the Meddash eCOA Pro translation workflow.
//
// Before an instrument can be translated, every piece of text a respondent
// can see has to be pulled out of the instrument definition into individual
// translatable strings. This module does that extraction: given an S2
// instrument definition it produces one translation_string record (see
// docs/data-model.md) per string, with a stable key derived from the item
// and option ids, so the same definition always produces the same key set
// and a translation can be matched back to its source across versions.
//
// Extracted string classes, in key order:
//   instrument.title                     the instrument name
//   item.<itemId>.label                  an item's label
//   item.<itemId>.instructions           an item's instructions, when the
//                                        definition carries them
//   item.<itemId>.option.<value>.label   a choice option's label

import type { InstrumentDefinition } from "../engine/types.ts";

export type TranslationStringStatus =
  | "pending"
  | "translated"
  | "reviewed"
  | "approved";

/**
 * One translatable string, shaped like the `translation_string` table
 * (camelCase in TypeScript). `instrumentVersionId` is the target-language
 * instrument version the string belongs to. `sourceLanguage` is carried
 * from the source version's definition; in the database it is the source
 * instrument_version's language, not a column on translation_string.
 */
export interface TranslationString {
  id: string;
  instrumentVersionId: string;
  stringKey: string;
  sourceLanguage: string;
  sourceText: string;
  language: string;
  translatedText: string | null;
  status: TranslationStringStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractStringsOptions {
  /** The target-language instrument version the strings belong to. */
  instrumentVersionId: string;
  /** Target language code, for example "fr". */
  targetLanguage: string;
  nowIso: string;
  /** Deterministic id hook for tests and fixtures; defaults to random UUIDs. */
  idFor?: (stringKey: string) => string;
}

/**
 * Extract every translatable string from an instrument definition. The
 * records come back in a stable order: the instrument title first, then
 * per item (in definition order) the label, the instructions when present,
 * and the option labels in option order. Every record starts with
 * translatedText null and status "pending".
 */
export function extractStrings(
  definition: InstrumentDefinition,
  options: ExtractStringsOptions,
): TranslationString[] {
  const make = (stringKey: string, sourceText: string): TranslationString => ({
    id: options.idFor
      ? options.idFor(stringKey)
      : globalThis.crypto.randomUUID(),
    instrumentVersionId: options.instrumentVersionId,
    stringKey,
    sourceLanguage: definition.version.language,
    sourceText,
    language: options.targetLanguage,
    translatedText: null,
    status: "pending",
    createdAt: options.nowIso,
    updatedAt: options.nowIso,
  });

  const strings: TranslationString[] = [make("instrument.title", definition.name)];
  for (const item of definition.items) {
    strings.push(make(`item.${item.id}.label`, item.label));
    // The S2 item format reserves an optional instructions field; a
    // definition that carries one gets it extracted like any other string.
    const instructions = (item as { instructions?: unknown }).instructions;
    if (typeof instructions === "string" && instructions.trim() !== "") {
      strings.push(make(`item.${item.id}.instructions`, instructions));
    }
    for (const option of item.options ?? []) {
      strings.push(
        make(`item.${item.id}.option.${option.value}.label`, option.label),
      );
    }
  }
  return strings;
}

/**
 * Fill in translations from a string-key to translated-text map. Each
 * matched string gets its translatedText and moves to status "translated".
 * A key in the map that matches no extracted string throws: a translation
 * with nowhere to land is a defect in the translation file, not data to
 * silently drop.
 */
export function applyTranslations(
  strings: TranslationString[],
  translations: Record<string, string>,
  nowIso: string,
): TranslationString[] {
  const known = new Set(strings.map((s) => s.stringKey));
  for (const key of Object.keys(translations)) {
    if (!known.has(key)) {
      throw new Error(`Translation supplied for unknown string key: ${key}`);
    }
  }
  for (const record of strings) {
    const text = translations[record.stringKey];
    if (text !== undefined) {
      record.translatedText = text;
      record.status = "translated";
      record.updatedAt = nowIso;
    }
  }
  return strings;
}

/** Move one string along the review lifecycle: translated, reviewed, approved. */
export function setStringStatus(
  strings: TranslationString[],
  stringKey: string,
  status: Exclude<TranslationStringStatus, "pending">,
  nowIso: string,
): TranslationString {
  const record = strings.find((s) => s.stringKey === stringKey);
  if (!record) throw new Error(`Unknown string key: ${stringKey}`);
  if (record.translatedText === null) {
    throw new Error(`String has no translation yet: ${stringKey}`);
  }
  record.status = status;
  record.updatedAt = nowIso;
  return record;
}

export interface TranslationCoverage {
  total: number;
  byStatus: Record<TranslationStringStatus, number>;
  /** Strings with a translation in place (any status past pending). */
  translated: number;
}

/** Count a string set by status, for progress reporting. */
export function translationCoverage(
  strings: TranslationString[],
): TranslationCoverage {
  const byStatus: Record<TranslationStringStatus, number> = {
    pending: 0,
    translated: 0,
    reviewed: 0,
    approved: 0,
  };
  for (const record of strings) byStatus[record.status] += 1;
  return {
    total: strings.length,
    byStatus,
    translated: strings.length - byStatus.pending,
  };
}
