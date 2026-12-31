"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Loader, Plus, RotateCcw, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { Button, Card, Input, Modal } from "@/components/ui";
import { getCroppedImg } from "@/lib/crop-image";
import type { ClassLevel } from "@/lib/intensity";
import type { MemberTier } from "@/lib/levels";
import {
    DEFAULT_NAV_ICONS,
    NAV_KEYS,
    NAV_LABELS,
    type NavIcons,
    type NavKey,
    type StudioSettings,
} from "@/lib/settings/schema";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";

/** Large enough for the 24px nav icon on high-density screens. */
const ICON_SIZE = 256;

type SaveBody =
    | { memberLevels: MemberTier[] }
    | { classLevels: ClassLevel[]; moveTo: Record<string, string> }
    | { navIcon: { key: NavKey; url: string | null } };

type Save = (body: SaveBody) => Promise<StudioSettings>;

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Something went wrong.";
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.error ?? fallback);
    return data as T;
}

export default function AdminSettingsPage() {
    const { update } = useStudioSettings();
    const [settings, setSettings] = useState<StudioSettings | null>(null);
    const [loadError, setLoadError] = useState("");

    useEffect(() => {
        fetch("/api/admin/settings", { cache: "no-store" })
            .then((res) => readJson<{ settings: StudioSettings }>(res, "Failed to load settings."))
            .then((data) => setSettings(data.settings))
            .catch((error) => setLoadError(errorMessage(error)));
    }, []);

    async function save(body: SaveBody): Promise<StudioSettings> {
        const res = await fetch("/api/admin/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const data = await readJson<{ settings: StudioSettings }>(res, "Failed to save.");
        setSettings(data.settings);
        update(data.settings);
        return data.settings;
    }

    return (
        <div className="p-6 md:p-8 flex flex-col gap-6 max-w-3xl mx-auto font-sans">
            <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary-100 text-primary-700">
                    <SlidersHorizontal className="h-5 w-5" strokeWidth={1.75} />
                </span>
                <div>
                    <h1 className="font-display text-h1 font-semibold text-neutral-ink">
                        Levels &amp; Icons
                    </h1>
                    <p className="text-body-sm text-neutral-text-2">
                        Member levels, class levels and the bottom bar tigers
                    </p>
                </div>
            </div>

            {settings ? (
                <>
                    <MemberLevelsForm initial={settings.memberLevels} onSave={save} />
                    <ClassLevelsForm initial={settings.classLevels} onSave={save} />
                    <NavIconsSection icons={settings.navIcons} onSave={save} />
                </>
            ) : loadError ? (
                <p role="alert" className="text-body-sm text-error-fg">{loadError}</p>
            ) : (
                <div className="flex justify-center py-20">
                    <Loader className="h-6 w-6 animate-spin text-neutral-text-3" />
                </div>
            )}
        </div>
    );
}

function SettingsForm({
    title,
    description,
    onSubmit,
    children,
}: {
    title: string;
    description: string;
    onSubmit: () => Promise<void>;
    children: ReactNode;
}) {
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState("");

    async function handleSubmit(event: FormEvent) {
        event.preventDefault();
        setSaving(true);
        setSaved(false);
        setError("");
        try {
            await onSubmit();
            setSaved(true);
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setSaving(false);
        }
    }

    return (
        <Card>
            <form onSubmit={handleSubmit} onChange={() => setSaved(false)} onClick={() => setSaved(false)} className="flex flex-col gap-4">
                <div>
                    <h2 className="font-display text-h3 font-semibold text-neutral-ink">{title}</h2>
                    <p className="text-body-sm text-neutral-text-2">{description}</p>
                </div>
                {children}
                {error && <p role="alert" className="text-body-sm text-error-fg">{error}</p>}
                <div className="flex items-center justify-end gap-3">
                    {saved && (
                        <span role="status" className="text-body-sm text-neutral-text-2">Saved</span>
                    )}
                    <Button type="submit" loading={saving}>Save</Button>
                </div>
            </form>
        </Card>
    );
}

function AddLevelButton({ onClick }: { onClick: () => void }) {
    return (
        <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={onClick}
        >
            Add level
        </Button>
    );
}

function RemoveLevelButton({
    label,
    disabled,
    onClick,
}: {
    label: string;
    disabled: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-label={`Remove ${label || "new level"}`}
            title="Remove"
            disabled={disabled}
            onClick={onClick}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-sm text-error-fg hover:bg-error-bg/20 disabled:pointer-events-none disabled:opacity-30"
        >
            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
        </button>
    );
}

/** Counts stay as text while typing so a field can be cleared. */
function toMemberRows(tiers: MemberTier[]) {
    return tiers.map((tier) => ({ ...tier, at: String(tier.at) }));
}

function MemberLevelsForm({ initial, onSave }: { initial: MemberTier[]; onSave: Save }) {
    const [rows, setRows] = useState(() => toMemberRows(initial));

    function change(index: number, patch: { label?: string; at?: string }) {
        setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    }

    function remove(index: number) {
        setRows((prev) =>
            prev
                .filter((_, i) => i !== index)
                // Whoever is first is where new members start.
                .map((row, i) => (i === 0 ? { ...row, at: "0" } : row)),
        );
    }

    async function submit() {
        const memberLevels = rows
            .map((row) => ({ ...row, at: Number(row.at) }))
            .sort((a, b) => a.at - b.at);
        setRows(toMemberRows((await onSave({ memberLevels })).memberLevels));
    }

    return (
        <SettingsForm
            title="Member levels"
            description="Members move up as they attend classes. Saving applies to everyone right away, and levels are put in order of class count."
            onSubmit={submit}
        >
            <div className="grid grid-cols-[1fr_6rem_2.75rem] items-center gap-x-2 gap-y-2">
                <span className="text-caption font-medium text-neutral-text-2">Name</span>
                <span className="col-span-2 text-caption font-medium text-neutral-text-2">From classes</span>
                {rows.map((row, i) => (
                    <div key={row.code} className="contents">
                        <Input
                            aria-label={`Level ${i + 1} name`}
                            value={row.label}
                            maxLength={30}
                            required
                            onChange={(e) => change(i, { label: e.target.value })}
                        />
                        <Input
                            aria-label={`Level ${i + 1} starts at this many classes`}
                            type="number"
                            min={i === 0 ? 0 : 1}
                            step={1}
                            value={row.at}
                            required
                            disabled={i === 0}
                            onChange={(e) => change(i, { at: e.target.value })}
                        />
                        <RemoveLevelButton
                            label={row.label}
                            disabled={rows.length === 1}
                            onClick={() => remove(i)}
                        />
                    </div>
                ))}
            </div>
            <AddLevelButton
                onClick={() =>
                    setRows((prev) => [...prev, { code: `level-${crypto.randomUUID()}`.slice(0, 40), label: "", at: "" }])
                }
            />
        </SettingsForm>
    );
}

interface ClassLevelRow extends ClassLevel {
    /** React key: a new level's code changes while it is typed. */
    id: string;
    /** Classes may already use a saved level's code, so it can't be edited. */
    saved: boolean;
}

function toClassRows(levels: ClassLevel[]): ClassLevelRow[] {
    return levels.map((level) => ({ ...level, id: level.code, saved: true }));
}

function ClassLevelsForm({ initial, onSave }: { initial: ClassLevel[]; onSave: Save }) {
    const [rows, setRows] = useState(() => toClassRows(initial));
    const [removed, setRemoved] = useState<(ClassLevelRow & { moveToId: string })[]>([]);

    function change(id: string, patch: Partial<ClassLevel>) {
        setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    }

    function remove(row: ClassLevelRow) {
        setRows((prev) => prev.filter((r) => r.id !== row.id));
        if (row.saved) setRemoved((prev) => [...prev, { ...row, moveToId: "" }]);
    }

    function undo(level: ClassLevelRow) {
        setRemoved((prev) => prev.filter((r) => r.id !== level.id));
        const { id, code, label, saved } = level;
        setRows((prev) => [...prev, { id, code, label, saved }]);
    }

    async function submit() {
        const moveTo: Record<string, string> = {};
        for (const level of removed) {
            const target = rows.find((row) => row.id === level.moveToId);
            if (target) moveTo[level.code] = target.code;
        }
        const { classLevels } = await onSave({
            classLevels: rows.map(({ code, label }) => ({ code, label })),
            moveTo,
        });
        setRows(toClassRows(classLevels));
        setRemoved([]);
    }

    return (
        <SettingsForm
            title="Class levels"
            description="The names shown on classes. The short code is what CSV files use, and can't change once saved."
            onSubmit={submit}
        >
            <div className="grid grid-cols-[4.5rem_1fr_2.75rem] items-center gap-2">
                <span className="text-caption font-medium text-neutral-text-2">Code</span>
                <span className="col-span-2 text-caption font-medium text-neutral-text-2">Name</span>
                {rows.map((row, i) => (
                    <div key={row.id} className="contents">
                        <Input
                            aria-label={`Class level ${i + 1} code`}
                            value={row.code}
                            maxLength={3}
                            pattern="[A-Z0-9]{1,3}"
                            title="1 to 3 letters or numbers"
                            required
                            disabled={row.saved}
                            onChange={(e) => change(row.id, { code: e.target.value.toUpperCase() })}
                        />
                        <Input
                            aria-label={`Class level ${i + 1} name`}
                            value={row.label}
                            maxLength={30}
                            required
                            onChange={(e) => change(row.id, { label: e.target.value })}
                        />
                        <RemoveLevelButton
                            label={row.label}
                            disabled={rows.length === 1}
                            onClick={() => remove(row)}
                        />
                    </div>
                ))}
            </div>
            <AddLevelButton
                onClick={() =>
                    setRows((prev) => [...prev, { id: crypto.randomUUID(), code: "", label: "", saved: false }])
                }
            />
            {removed.map((level) => (
                <div
                    key={level.id}
                    className="flex flex-wrap items-center gap-2 rounded-sm border border-neutral-line p-3 text-body-sm text-neutral-text-2"
                >
                    <label htmlFor={`move-${level.id}`} className="flex-1">
                        Removing <strong className="text-neutral-ink">{level.label}</strong>. Move its classes to:
                    </label>
                    <select
                        id={`move-${level.id}`}
                        value={rows.some((row) => row.id === level.moveToId) ? level.moveToId : ""}
                        required
                        onChange={(e) =>
                            setRemoved((prev) =>
                                prev.map((r) => (r.id === level.id ? { ...r, moveToId: e.target.value } : r)),
                            )
                        }
                        className="h-9 rounded-sm border border-neutral-line bg-neutral-card px-2 text-neutral-text focus-visible:outline-primary-500"
                    >
                        <option value="">Choose a level</option>
                        {rows.map((row) => (
                            <option key={row.id} value={row.id}>{row.label || row.code || "New level"}</option>
                        ))}
                    </select>
                    <Button type="button" variant="ghost" size="sm" onClick={() => undo(level)}>Undo</Button>
                </div>
            ))}
        </SettingsForm>
    );
}

function NavIconsSection({
    icons,
    onSave,
}: {
    icons: NavIcons;
    onSave: Save;
}) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [editing, setEditing] = useState<NavKey | null>(null);
    const [cropSrc, setCropSrc] = useState<string | null>(null);
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [zoom, setZoom] = useState(1);
    const [area, setArea] = useState<Area | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    function pickFile(key: NavKey) {
        setEditing(key);
        setError("");
        fileInputRef.current?.click();
    }

    function openCropper(file: File) {
        const reader = new FileReader();
        reader.onload = () => {
            setCrop({ x: 0, y: 0 });
            setZoom(1);
            setArea(null);
            setCropSrc(reader.result as string);
        };
        reader.onerror = () => setError("Couldn't read that file.");
        reader.readAsDataURL(file);
    }

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    function uploadCrop() {
        if (!editing || !cropSrc || !area) return;
        void run(async () => {
            const blob = await getCroppedImg(cropSrc, area, ICON_SIZE).catch(() => {
                throw new Error("Couldn't read that image. Try a JPG, PNG or WEBP file.");
            });
            const formData = new FormData();
            formData.append("file", new File([blob], "nav-icon.jpg", { type: "image/jpeg" }));
            const res = await fetch("/api/admin/home-banners/upload", { method: "POST", body: formData });
            const { url } = await readJson<{ url: string }>(res, "Failed to upload the image.");
            await onSave({ navIcon: { key: editing, url } });
            setCropSrc(null);
        });
    }

    return (
        <Card className="flex flex-col gap-4">
            <div>
                <h2 className="font-display text-h3 font-semibold text-neutral-ink">Bottom bar tigers</h2>
                <p className="text-body-sm text-neutral-text-2">
                    The round pictures in the app&apos;s bottom bar. Changes save right away.
                </p>
            </div>

            <ul className="flex flex-col divide-y divide-neutral-line">
                {NAV_KEYS.map((key) => (
                    <li key={key} className="flex flex-wrap items-center gap-3 py-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={icons[key]}
                            alt=""
                            className="h-14 w-14 rounded-full border border-neutral-line bg-white object-cover"
                        />
                        <span className="flex-1 text-body font-medium text-neutral-ink">{NAV_LABELS[key]}</span>
                        {icons[key] !== DEFAULT_NAV_ICONS[key] && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Reset ${NAV_LABELS[key]} picture`}
                                leftIcon={<RotateCcw className="h-4 w-4" />}
                                onClick={() => run(async () => void (await onSave({ navIcon: { key, url: null } })))}
                            >
                                Reset
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            aria-label={`Replace ${NAV_LABELS[key]} picture`}
                            leftIcon={<Upload className="h-4 w-4" />}
                            onClick={() => pickFile(key)}
                        >
                            Replace
                        </Button>
                    </li>
                ))}
            </ul>
            {error && !cropSrc && <p role="alert" className="text-body-sm text-error-fg">{error}</p>}

            <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) openCropper(file);
                    e.target.value = "";
                }}
            />

            <Modal
                open={cropSrc !== null}
                onClose={() => !busy && setCropSrc(null)}
                title={editing ? `${NAV_LABELS[editing]} picture` : "Picture"}
            >
                <div className="flex flex-col gap-4">
                    {cropSrc && (
                        <div className="relative h-64 w-full overflow-hidden rounded-md bg-white">
                            {/* Zooming out past the image is allowed so tall tigers fit; the gap is filled white. */}
                            <Cropper
                                image={cropSrc}
                                crop={crop}
                                zoom={zoom}
                                minZoom={0.5}
                                maxZoom={4}
                                aspect={1}
                                cropShape="round"
                                showGrid={false}
                                restrictPosition={false}
                                onCropChange={setCrop}
                                onZoomChange={setZoom}
                                onCropComplete={(_, pixels) => setArea(pixels)}
                            />
                        </div>
                    )}
                    <label className="flex items-center gap-3 text-caption text-neutral-text-2">
                        Zoom
                        <input
                            type="range"
                            min={0.5}
                            max={4}
                            step={0.05}
                            value={zoom}
                            onChange={(e) => setZoom(Number(e.target.value))}
                            className="flex-1"
                        />
                    </label>
                    {error && <p role="alert" className="text-body-sm text-error-fg">{error}</p>}
                    <div className="flex gap-3">
                        <Button
                            type="button"
                            variant="secondary"
                            fullWidth
                            disabled={busy}
                            onClick={() => setCropSrc(null)}
                        >
                            Cancel
                        </Button>
                        <Button type="button" fullWidth loading={busy} disabled={!area} onClick={uploadCrop}>
                            Save picture
                        </Button>
                    </div>
                </div>
            </Modal>
        </Card>
    );
}
