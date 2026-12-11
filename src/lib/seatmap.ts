// Plan de salle : types et fonctions pures, partagés par le client et le serveur.

export type SeatTemplate = "theatre" | "cinema" | "arena" | "concert" | "arene"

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
    { value: "arena", label: "Arène de lutte", hint: "Gradins ovales autour de l'arène", stage: "ARÈNE" },
    { value: "concert", label: "Concert", hint: "Scène, zones VIP et grande salle", stage: "SCÈNE" },
    { value: "arene", label: "Arène (ancien plan)", hint: "Ancien modèle en rangées courbes", stage: "RING" },
]

/** Modèles proposés au promoteur (l'ancien plan n'est gardé que pour les événements qui l'utilisent déjà). */
export const SELECTABLE_TEMPLATES = SEAT_TEMPLATES.filter((t) => t.value !== "arene")

/** Couleurs des zones, de la plus proche de la scène à la plus éloignée. */
export const ZONE_COLORS = ["#F5A623", "#2D75B6", "#1B8B3D", "#8B5CF6", "#EC4899", "#14B8A6", "#EF4444"]

/** Modèle conseillé selon la catégorie de l'événement. */
export function suggestTemplate(category: string): SeatTemplate {
    const c = (category || "").toUpperCase()
    if (c === "SPORT") return "arena"
    if (c === "MUSIQUE") return "concert"
    return "theatre"
}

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
