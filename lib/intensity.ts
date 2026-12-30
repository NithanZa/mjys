// Shared class-intensity levels. Stored/imported/exported as single-letter codes.
// Display names are edited at /admin/settings; read them from the studio settings.
export const INTENSITIES = ["A", "B", "I"] as const;
export type Intensity = (typeof INTENSITIES)[number];
export type IntensityLabels = Record<Intensity, string>;

export const DEFAULT_INTENSITY_LABELS: IntensityLabels = {
    A: "All Level",
    B: "Basic",
    I: "Intermediate",
};

export function isIntensity(value: string): value is Intensity {
    return (INTENSITIES as readonly string[]).includes(value);
}

export function intensityLabel(value: string, labels: IntensityLabels): string {
    return isIntensity(value) ? labels[value] : value;
}
