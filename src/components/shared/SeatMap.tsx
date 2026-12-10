"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Minus, Plus } from "lucide-react"
import { cn, formatPrice } from "@/lib/utils"
import { SEAT_TEMPLATES, buildRows, type SeatInfo, type SeatMapDef } from "@/lib/seatmap"

export interface SeatMapZoneInfo {
    label: string
    price: number
}

interface SeatMapProps {
    seatMap: SeatMapDef
    zones: Record<string, SeatMapZoneInfo>
    taken?: Set<string>
    selected?: string[]
    onToggle?: (seat: SeatInfo) => void
    readOnly?: boolean // aperçu promoteur
}

const ZONE_COLORS = ["#F5A623", "#2D75B6", "#1B8B3D", "#8B5CF6", "#EC4899", "#14B8A6", "#EF4444"]
const SEAT = 26

export default function SeatMap({ seatMap, zones, taken, selected = [], onToggle, readOnly }: SeatMapProps) {
    const [zoom, setZoom] = useState(1)
    const scrollerRef = useRef<HTMLDivElement>(null)
    const rows = useMemo(() => buildRows(seatMap), [seatMap])
    const widest = useMemo(() => Math.max(1, ...seatMap.zones.map((z) => Math.min(z.perRow, z.count))), [seatMap])

    // Zoom de départ : tout le plan tient dans la largeur de l'écran (sans passer sous 0,7 pour rester cliquable)
    useEffect(() => {
        const el = scrollerRef.current
        if (!el) return
        const needed = widest * (SEAT + 4) + 2 * 28 + 14 + 24
        setZoom(Math.max(0.7, Math.min(1, +(el.clientWidth / needed).toFixed(2))))
    }, [widest])

    // Garde le plan centré quand il déborde (au départ et à chaque zoom)
    useEffect(() => {
        const el = scrollerRef.current
        if (el) el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
    }, [zoom, rows.length])
    const selectedSet = useMemo(() => new Set(selected), [selected])
    const template = SEAT_TEMPLATES.find((t) => t.value === seatMap.template) || SEAT_TEMPLATES[0]
    const curve = seatMap.template === "arene" ? 18 : seatMap.template === "theatre" ? 10 : 0

    const colorOf = (zoneKey: string) => {
        const i = seatMap.zones.findIndex((z) => z.key === zoneKey)
        return ZONE_COLORS[(i < 0 ? 0 : i) % ZONE_COLORS.length]
    }

    return (
        <div className="space-y-3">
            {/* Légende des zones */}
            <div className="flex flex-wrap gap-2">
                {seatMap.zones.map((z) => {
                    const info = zones[z.key]
                    return (
                        <span
                            key={z.key}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-gray-50 border border-gray-100 text-[#1A2D42]"
                        >
                            <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorOf(z.key) }} />
                            {info?.label || z.key}
                            {info && info.price > 0 && <span className="text-gray-400 font-semibold">· {formatPrice(info.price)}</span>}
                        </span>
                    )
                })}
            </div>

            {/* Plan */}
            <div className="relative rounded-3xl bg-[#F4F6F9] border border-gray-100 overflow-hidden">
                <div className="absolute top-2 right-2 z-10 flex gap-1.5">
                    <button
                        type="button"
                        aria-label="Dézoomer"
                        onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.2).toFixed(2)))}
                        className="w-8 h-8 rounded-full bg-white shadow border border-gray-100 flex items-center justify-center text-gray-600 active:scale-90"
                    >
                        <Minus className="w-4 h-4" />
                    </button>
                    <button
                        type="button"
                        aria-label="Zoomer"
                        onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.2).toFixed(2)))}
                        className="w-8 h-8 rounded-full bg-white shadow border border-gray-100 flex items-center justify-center text-gray-600 active:scale-90"
                    >
                        <Plus className="w-4 h-4" />
                    </button>
                </div>

                <div ref={scrollerRef} className="overflow-auto max-h-[52vh] px-3 pt-12 pb-5">
                    <div className="inline-flex min-w-full flex-col items-center gap-[6px]" style={{ zoom }}>
                        {/* Scène / écran / ring */}
                        {seatMap.template === "arene" ? (
                            <div className="w-28 h-28 rounded-full border-4 border-[#1A2D42]/80 bg-gradient-to-br from-[#1A2D42] to-[#2D4A6B] text-white flex items-center justify-center text-xs font-bold tracking-[0.25em] mb-4 shadow-lg">
                                {template.stage}
                            </div>
                        ) : seatMap.template === "cinema" ? (
                            <div className="w-[70%] min-w-[180px] h-2 rounded-full bg-gradient-to-r from-transparent via-[#1A2D42] to-transparent mb-1" />
                        ) : (
                            <div className="w-[70%] min-w-[180px] py-2 rounded-b-[2rem] rounded-t-md bg-gradient-to-b from-[#1A2D42] to-[#2D4A6B] text-white text-center text-xs font-bold tracking-[0.3em] mb-3 shadow-lg">
                                {template.stage}
                            </div>
                        )}
                        {seatMap.template === "cinema" && (
                            <p className="text-[10px] font-bold tracking-[0.3em] text-gray-400 mb-2">{template.stage}</p>
                        )}

                        {rows.map((row, rowIdx) => {
                            const n = row.seats.length
                            const center = (n - 1) / 2
                            const firstOfZone = rowIdx === 0 || rows[rowIdx - 1].zone !== row.zone
                            const aisleAfter = n >= 12 ? Math.floor(n / 2) : -1
                            return (
                                <div key={row.label} className="flex flex-col items-center gap-[6px]">
                                    {firstOfZone && rowIdx > 0 && <div className="h-3" />}
                                    <div className="flex items-center gap-[4px]">
                                        <span className="w-5 text-[10px] font-bold text-gray-400 text-right pr-1">{row.label}</span>
                                        <div className="flex items-center gap-[4px]">
                                            {row.seats.map((seat, i) => {
                                                const isTaken = taken?.has(seat.id) ?? false
                                                const isSelected = selectedSet.has(seat.id)
                                                const color = colorOf(seat.zone)
                                                const dy = curve && center > 0 ? curve * Math.pow((i - center) / center, 2) : 0
                                                const info = zones[seat.zone]
                                                return (
                                                    <button
                                                        key={seat.id}
                                                        type="button"
                                                        disabled={readOnly || isTaken}
                                                        aria-pressed={isSelected}
                                                        aria-label={`Place ${seat.id}${info ? `, ${info.label}` : ""}${isTaken ? ", occupée" : ""}`}
                                                        onClick={() => onToggle?.(seat)}
                                                        style={{
                                                            width: SEAT,
                                                            height: SEAT,
                                                            transform: dy ? `translateY(${dy}px)` : undefined,
                                                            marginRight: i === aisleAfter - 1 ? 14 : 0,
                                                            ...(isSelected
                                                                ? { background: "#1B8B3D", borderColor: "#1B8B3D", color: "#fff" }
                                                                : isTaken
                                                                  ? {}
                                                                  : { borderColor: color, background: `${color}22`, color: "#1A2D42" }),
                                                        }}
                                                        className={cn(
                                                            "rounded-md border text-[9px] font-bold flex items-center justify-center shrink-0 transition-transform",
                                                            isTaken && "bg-gray-200 border-gray-200 text-gray-300 cursor-not-allowed",
                                                            !isTaken && !readOnly && "active:scale-90",
                                                            readOnly && "cursor-default"
                                                        )}
                                                    >
                                                        {isSelected ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : isTaken ? "" : seat.number}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                        <span className="w-5 text-[10px] font-bold text-gray-400 pl-1">{row.label}</span>
                                    </div>
                                </div>
                            )
                        })}
                        {curve > 0 && <div style={{ height: curve }} />}
                    </div>
                </div>
            </div>

            {/* Légende des états */}
            <div className="flex items-center justify-center gap-4 text-[11px] font-semibold text-gray-500">
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded border border-[#2D75B6] bg-[#2D75B6]/15" /> Libre
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-[#1B8B3D]" /> Votre choix
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded bg-gray-200" /> Occupée
                </span>
            </div>
        </div>
    )
}
