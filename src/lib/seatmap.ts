// Plan de salle : types et fonctions pures, partagés par le client et le serveur.

export type SeatTemplate = "theatre" | "cinema" | "arene"

export interface SeatMapZone {
    key: string // clé de la zone tarifaire (vip, tribune, custom_xxx…)
    count: number // nombre de places
    perRow: number // places par rangée
}

export interface SeatMapDef {
    template: SeatTemplate
    zones: SeatMapZone[] // de la plus proche de la scène à la plus éloignée
}

export interface SeatInfo {
    id: string // ex: "A-12" (unique pour tout l'événement)
    zone: string
    row: string
    number: number
}

export interface SeatRow {
    zone: string
    label: string
    seats: SeatInfo[]
}

export const SEAT_TEMPLATES: { value: SeatTemplate; label: string; hint: string; stage: string }[] = [
    { value: "theatre", label: "Théâtre / Spectacle", hint: "Rangées en arc face à la scène", stage: "SCÈNE" },
    { value: "cinema", label: "Cinéma", hint: "Rangées droites face à l'écran", stage: "ÉCRAN" },
    { value: "arene", label: "Arène / Ring", hint: "Gradins autour du ring (lutte, boxe)", stage: "RING" },
]

export const MAX_SEATS_PER_ORDER = 10
export const MAX_SEATS_PER_EVENT = 5000
export const HOLD_MINUTES = 10

/** 0 -> A, 25 -> Z, 26 -> AA … */
export function rowLabel(index: number): string {
    let s = ""
    let i = index
    do {
        s = String.fromCharCode(65 + (i % 26)) + s
        i = Math.floor(i / 26) - 1
    } while (i >= 0)
    return s
}

/** Nombre de places par rangée conseillé pour une zone. */
export function suggestPerRow(count: number): number {
    if (!count || count <= 0) return 1
    return Math.min(30, Math.max(4, Math.round(Math.sqrt(count * 1.8))))
}

/** Valide un plan reçu de la base ou d'un client. Renvoie null s'il est invalide. */
export function parseSeatMap(raw: unknown): SeatMapDef | null {
    if (!raw || typeof raw !== "object") return null
    const r = raw as { template?: unknown; zones?: unknown }
    if (!SEAT_TEMPLATES.some((t) => t.value === r.template)) return null
    if (!Array.isArray(r.zones) || r.zones.length === 0 || r.zones.length > 30) return null

    const zones: SeatMapZone[] = []
    let total = 0
    const seen = new Set<string>()
    for (const z of r.zones as Record<string, unknown>[]) {
        const key = typeof z?.key === "string" ? z.key : ""
        const count = Number(z?.count)
        const perRow = Number(z?.perRow)
        if (!key || key.length > 80 || seen.has(key)) return null
        if (!Number.isInteger(count) || count < 1 || count > MAX_SEATS_PER_EVENT) return null
        if (!Number.isInteger(perRow) || perRow < 1 || perRow > 60) return null
        seen.add(key)
        total += count
        zones.push({ key, count, perRow })
    }
    if (total > MAX_SEATS_PER_EVENT) return null
    return { template: r.template as SeatTemplate, zones }
}

/** Construit toutes les rangées. Les lettres de rangée se suivent d'une zone à l'autre. */
export function buildRows(def: SeatMapDef): SeatRow[] {
    const rows: SeatRow[] = []
    let rowIndex = 0
    for (const zone of def.zones) {
        let remaining = zone.count
        while (remaining > 0) {
            const n = Math.min(zone.perRow, remaining)
            const label = rowLabel(rowIndex++)
            rows.push({
                zone: zone.key,
                label,
                seats: Array.from({ length: n }, (_, i) => ({
                    id: `${label}-${i + 1}`,
                    zone: zone.key,
                    row: label,
                    number: i + 1,
                })),
            })
            remaining -= n
        }
    }
    return rows
}

export function seatLookup(def: SeatMapDef): Map<string, SeatInfo> {
    const map = new Map<string, SeatInfo>()
    for (const row of buildRows(def)) for (const s of row.seats) map.set(s.id, s)
    return map
}

/** Réglage du formulaire promoteur -> plan enregistré (zones les plus chères devant). */
export interface SeatMapConfig {
    enabled: boolean
    template: SeatTemplate
    perRow: Record<string, string> // saisie libre, vide = valeur conseillée
}

export interface SeatMapZoneInput {
    key: string
    label: string
    count: number
    price: number
}

export function buildSeatMapDef(config: SeatMapConfig, zones: SeatMapZoneInput[]): SeatMapDef | null {
    if (!config.enabled) return null
    const usable = zones
        .filter((z) => Number.isInteger(z.count) && z.count > 0)
        .sort((a, b) => b.price - a.price)
    if (usable.length === 0) return null
    return parseSeatMap({
        template: config.template,
        zones: usable.map((z) => {
            const typed = parseInt(config.perRow[z.key] || "", 10)
            return { key: z.key, count: z.count, perRow: typed > 0 ? Math.min(typed, 60) : suggestPerRow(z.count) }
        }),
    })
}

export function seatMapToConfig(def: SeatMapDef | null): SeatMapConfig {
    if (!def) return { enabled: false, template: "theatre", perRow: {} }
    const perRow: Record<string, string> = {}
    def.zones.forEach((z) => { perRow[z.key] = String(z.perRow) })
    return { enabled: true, template: def.template, perRow }
}
