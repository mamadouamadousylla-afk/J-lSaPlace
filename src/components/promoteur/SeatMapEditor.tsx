"use client"

import { useMemo } from "react"
import { LayoutGrid } from "lucide-react"
import dynamic from "next/dynamic"
const SeatMap = dynamic(() => import("@/components/shared/VenueMap3D"), { ssr: false, loading: () => <div className="h-64 rounded-2xl bg-white/5 animate-pulse" /> })
import {
    SEAT_TEMPLATES,
    SELECTABLE_TEMPLATES,
    buildSeatMapDef,
    suggestPerRow,
    type SeatMapConfig,
    type SeatTemplate,
    type SeatMapZoneInput,
} from "@/lib/seatmap"

interface SeatMapEditorProps {
    zones: SeatMapZoneInput[] // zones actives avec leur nombre de places
    value: SeatMapConfig
    onChange: (next: SeatMapConfig) => void
    suggestedTemplate?: SeatTemplate // modèle conseillé selon la catégorie de l'événement
}

export default function SeatMapEditor({ zones, value, onChange, suggestedTemplate }: SeatMapEditorProps) {
    const def = useMemo(() => buildSeatMapDef(value, zones), [value, zones])
    const zoneInfo = useMemo(() => {
        const info: Record<string, { label: string; price: number }> = {}
        zones.forEach((z) => { info[z.key] = { label: z.label || z.key, price: z.price } })
        return info
    }, [zones])
    const usable = zones.filter((z) => z.count > 0)

    return (
        <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center shrink-0">
                        <LayoutGrid className="w-5 h-5 text-orange-500" />
                    </div>
                    <div>
                        <h2 className="font-bold text-gray-900">Plan de salle</h2>
                        <p className="text-xs text-gray-500 mt-0.5">
                            Le client choisit sa place sur un plan (théâtre, cinéma, arène…).
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={value.enabled}
                    onClick={() => onChange({ ...value, enabled: !value.enabled, template: !value.enabled && suggestedTemplate && value.template !== "arene" ? suggestedTemplate : value.template })}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${value.enabled ? "bg-orange-500" : "bg-gray-200"}`}
                >
                    <span className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow transition-all ${value.enabled ? "left-6" : "left-1"}`} />
                </button>
            </div>

            {value.enabled && (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(value.template === "arene" ? SEAT_TEMPLATES : SELECTABLE_TEMPLATES).map((t) => (
                            <button
                                key={t.value}
                                type="button"
                                onClick={() => onChange({ ...value, template: t.value })}
                                className={`text-left px-4 py-3 rounded-xl border-2 transition-all ${value.template === t.value ? "border-orange-500 bg-orange-50" : "border-gray-200"}`}
                            >
                                <span className={`block text-sm font-bold ${value.template === t.value ? "text-orange-600" : "text-gray-700"}`}>{t.label}</span>
                                <span className="block text-xs text-gray-500 mt-0.5">{t.hint}</span>
                            </button>
                        ))}
                    </div>

                    {value.template === "arena" ? (
                        <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-4 py-3">Les gradins ovales se calculent automatiquement à partir du nombre de places de chaque zone.</p>
                    ) : usable.length === 0 ? (
                        <p className="text-sm text-amber-600 bg-amber-50 rounded-xl px-4 py-3">
                            Renseignez d&apos;abord le nombre de places de vos zones ci-dessus : le plan se construit à partir de ces nombres.
                        </p>
                    ) : (
                        <div className="space-y-2">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Places par rangée</p>
                            {usable.map((z) => {
                                const suggested = suggestPerRow(z.count)
                                const perRow = parseInt(value.perRow[z.key] || "", 10) || suggested
                                return (
                                    <div key={z.key} className="flex items-center justify-between gap-3 bg-gray-50 rounded-xl px-4 py-2.5">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-gray-800 truncate">{z.label || z.key}</p>
                                            <p className="text-xs text-gray-500">{z.count} places → {Math.ceil(z.count / perRow)} rangées</p>
                                        </div>
                                        <input
                                            type="number"
                                            min={1}
                                            max={60}
                                            inputMode="numeric"
                                            value={value.perRow[z.key] ?? ""}
                                            placeholder={String(suggested)}
                                            onChange={(e) => onChange({ ...value, perRow: { ...value.perRow, [z.key]: e.target.value } })}
                                            className="w-20 px-3 py-2 rounded-lg border border-gray-200 text-sm text-center font-bold focus:outline-none focus:border-orange-400"
                                        />
                                    </div>
                                )
                            })}
                        </div>
                    )}

                    {def && (
                        <div className="space-y-2">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Aperçu côté client</p>
                            <div className="bg-[#0a0e1a] rounded-2xl p-3"><SeatMap seatMap={def} zones={zoneInfo} readOnly /></div>
                            <p className="text-xs text-gray-400">
                                Les zones les plus chères sont placées au plus près de la scène. Une fois des billets vendus, évitez de modifier le plan.
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
