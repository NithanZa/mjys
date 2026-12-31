// Class levels (stored as `ClassOccurrence.intensity`). Admins add, remove and
// rename them at /admin/settings; classes and CSV files hold the short code.
export interface ClassLevel {
    code: string;
    label: string;
}

export const DEFAULT_CLASS_LEVELS: ClassLevel[] = [
    { code: "A", label: "All Level" },
    { code: "B", label: "Basic" },
    { code: "I", label: "Intermediate" },
];

export function isClassLevel(code: unknown, levels: ClassLevel[]): code is string {
    return levels.some((level) => level.code === code);
}

export function classLevelLabel(code: string, levels: ClassLevel[]): string {
    return levels.find((level) => level.code === code)?.label ?? code;
}
