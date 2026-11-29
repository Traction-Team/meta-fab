/**
 * The factory formats Metafab reads. Adding a format is one entry here, plus
 * its first format in `FORMAT_FEATURES` for each feature it brings.
 */
export const FACTORY_FORMATS = [1, 2, 3] as const;

export type FactoryFormat = (typeof FACTORY_FORMATS)[number];

/** The newest format: the last one listed. */
export const LATEST_FORMAT = FACTORY_FORMATS[FACTORY_FORMATS.length - 1]!;

/** The first format that has each feature. */
export const FORMAT_FEATURES = {
  env: 2,
  skills: 2,
  directives: 2,
  automations: 2,
  workflowFiles: 3,
} as const;

export type FormatFeature = keyof typeof FORMAT_FEATURES;

/** Whether `value` is a format Metafab reads. */
export function isFactoryFormat(value: unknown): value is FactoryFormat {
  return (FACTORY_FORMATS as readonly unknown[]).includes(value);
}

/**
 * Whether a factory in `format` has `feature`. A missing format reads as the
 * lowest one, which is what a caller that defaults it passes.
 */
export function supportsFeature(format: FactoryFormat | undefined, feature: FormatFeature): boolean {
  return (format ?? FACTORY_FORMATS[0]) >= FORMAT_FEATURES[feature];
}

/** The formats as a message lists them: "1 or 2", then "1, 2 or 3". */
export function formatListText(): string {
  const formats = FACTORY_FORMATS.map(String);
  const last = formats[formats.length - 1] ?? "";
  const rest = formats.slice(0, -1).join(", ");
  return rest === "" ? last : `${rest} or ${last}`;
}
