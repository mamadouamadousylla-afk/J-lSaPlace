// Génération des plans de salle. Tout est calculé à partir du JSON enregistré sur l'événement
// (seat_map : modèle + zones avec nombre de places). Fonctions pures, partagées client / serveur :
// le serveur s'en sert pour vérifier qu'une place existe, le client pour dessiner le plan en 3D.

import { rowLabel, type SeatInfo, type SeatMapDef, type SeatRow, type SeatTemplate } from "./seatmap"

export interface VenueSeat extends SeatInfo {
    x: number // position sur le plan (unités = largeur d'un siège ~1,1)
    y: number // y vers le bas
    section: string // ex: "104"
}

export interface VenueSection {
    id: string
    zone: string
    x: number
    y: number
}

export interface VenueDecor {
    type: "rect" | "ellipse" | "label"
    x: number // centre
    y: number
    w: number
    h: number
    color: string
    text?: string
    textColor?: string
    size?: number // hauteur du texte en unités
    opacity?: number
}

export interface Venue {
    template: SeatTemplate
    seats: VenueSeat[]
    rows: SeatRow[]
    sections: VenueSection[]
    decor: VenueDecor[]
    bounds: { minX: number; maxX: number; minY: number; maxY: number }
}

const SP = 1.15 // écart entre deux sièges
const ROW_GAP = 1.2 // écart entre deux rangées
const pad2 = (n: number) => String(n).padStart(2, "0")
const perimeter = (a: number, b: number) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))

/** Répartit exactement `total` éléments proportionnellement à des poids. */
function distribute(total: number, weights: number[]): number[] {
    const sum = weights.reduce((s, w) => s + w, 0)
    const out = weights.map((w) => Math.floor((total * w) / sum))
    let rest = total - out.reduce((s, n) => s + n, 0)
    for (let i = out.length - 1; rest > 0; i = (i - 1 + out.length) % out.length, rest--) out[i]++
    return out
}

// ───────────────────────── Arène (lutte) : gradins ovales ─────────────────────────
function buildArena(def: SeatMapDef): Venue {
    const seats: VenueSeat[] = []
    const rows: SeatRow[] = []
    const sections: VenueSection[] = []
    let rowCounter = 0
    let a = 17
    let b = 11
    const a0 = a
    const b0 = b

    def.zones.forEach((zone, zi) => {
        // On ajoute des rangées (ellipses) jusqu'à pouvoir loger toutes les places
        const ellipses: { a: number; b: number; per: number }[] = []
        let capacity = 0
        while (capacity < zone.count) {
            const per = perimeter(a, b)
            ellipses.push({ a, b, per })
            capacity += Math.max(6, Math.floor(per / SP))
            a += ROW_GAP
            b += ROW_GAP
        }
        const perRow = distribute(zone.count, ellipses.map((e) => e.per))
        const minSeats = Math.max(1, Math.min(...perRow))
        const S = Math.max(3, Math.min(16, Math.round(minSeats / 6)))
        const gap = 0.1 // vide entre deux sections (radians)

        ellipses.forEach((e, ri) => {
            const label = rowLabel(rowCounter++)
            const n = perRow[ri]
            const rowSeats: VenueSeat[] = []
            let number = 0
            for (let s = 0; s < S; s++) {
                const cnt = Math.floor(n / S) + (s < n % S ? 1 : 0)
                const t0 = (2 * Math.PI * s) / S + gap / 2
                const t1 = (2 * Math.PI * (s + 1)) / S - gap / 2
                for (let k = 0; k < cnt; k++) {
                    const t = t0 + ((k + 0.5) / cnt) * (t1 - t0)
                    number++
                    rowSeats.push({
                        id: `${label}-${number}`,
                        zone: zone.key,
                        row: label,
                        number,
                        x: e.a * Math.cos(t),
                        y: e.b * Math.sin(t),
                        section: `${zi + 1}${pad2(s + 1)}`,
                    })
                }
            }
            seats.push(...rowSeats)
            rows.push({ zone: zone.key, label, seats: rowSeats })
        })

        // Numéro de section au milieu de chaque secteur
        const mid = ellipses[Math.floor(ellipses.length / 2)]
        for (let s = 0; s < S; s++) {
            const tm = (2 * Math.PI * (s + 0.5)) / S
            sections.push({ id: `${zi + 1}${pad2(s + 1)}`, zone: zone.key, x: mid.a * Math.cos(tm), y: mid.b * Math.sin(tm) })
        }
        a += 2.2
        b += 2.2
    })

    const outerA = a
    const outerB = b
    const decor: VenueDecor[] = [
        { type: "ellipse", x: 0, y: 0, w: outerA * 2 + 4, h: outerB * 2 + 4, color: "#101a2c", opacity: 1 },
        { type: "ellipse", x: 0, y: 0, w: (a0 - 1) * 2, h: (b0 - 1) * 2, color: "#8c6a3c" },
        { type: "ellipse", x: 0, y: 0, w: (a0 - 4) * 2, h: (b0 - 4) * 2, color: "#e2ad5b" },
        { type: "ellipse", x: 0, y: 0, w: 8, h: 8, color: "#c98f3f" },
        { type: "ellipse", x: 0, y: 0, w: 3.2, h: 3.2, color: "#b67d33" },
        { type: "label", x: 0, y: 0, w: 14, h: 3, color: "#00000000", text: "ARÈNE", textColor: "#5a3d12", size: 2.2 },
    ]
    return finish("arena", seats, rows, sections, decor)
}

// ───────────────────────── Concert : scène + blocs de sièges ─────────────────────────
function buildConcert(def: SeatMapDef): Venue {
    const seats: VenueSeat[] = []
    const rows: SeatRow[] = []
    const sections: VenueSection[] = []
    let rowCounter = 0

    const decor: VenueDecor[] = [
        { type: "rect", x: 0, y: 1.5, w: 22, h: 3, color: "#1d2c44", text: "FOND DE SCÈNE", textColor: "#c9d6ea", size: 1.1 },
        { type: "rect", x: 0, y: 7.5, w: 9, h: 9, color: "#22375a", text: "SCÈNE", textColor: "#e8f0ff", size: 1.5 },
        { type: "rect", x: 0, y: 14.5, w: 20, h: 5, color: "#1b2e4d", text: "SCÈNE", textColor: "#e8f0ff", size: 1.5 },
        { type: "label", x: -17, y: 20, w: 8, h: 2, color: "#00000000", text: "→ ENTRÉE", textColor: "#8fa3c4", size: 1.1 },
        { type: "label", x: 17, y: 20, w: 8, h: 2, color: "#00000000", text: "ENTRÉE ←", textColor: "#8fa3c4", size: 1.1 },
    ]

    /** Pose un bloc de sièges (grille) et renvoie sa hauteur. */
    const addBlock = (zoneKey: string, zi: number, count: number, cols: number, left: number, top: number, sectionBase: number): number => {
        const nRows = Math.ceil(count / cols)
        const parts = cols > 34 ? 3 : cols > 16 ? 2 : 1
        const aisle = 1.8
        const colsPerPart = (c: number) => Math.floor(c / parts) + (c % parts ? 1 : 0)
        const width = (cols - 1) * SP + (parts - 1) * aisle
        let remaining = count
        const sectionPos: { x: number; y: number }[] = []
        for (let r = 0; r < nRows; r++) {
            const n = Math.min(cols, remaining)
            remaining -= n
            const label = rowLabel(rowCounter++)
            const rowSeats: VenueSeat[] = []
            // la dernière rangée, plus courte, est centrée sur le bloc
            const rowOffset = ((cols - n) * SP) / 2
            for (let c = 0; c < n; c++) {
                const part = Math.min(parts - 1, Math.floor(c / colsPerPart(cols)))
                const x = left + rowOffset + c * SP + part * aisle
                const y = top + r * ROW_GAP
                rowSeats.push({
                    id: `${label}-${c + 1}`,
                    zone: zoneKey,
                    row: label,
                    number: c + 1,
                    x,
                    y,
                    section: `${zi + 1}${pad2(sectionBase + part + 1)}`,
                })
                if (r === Math.floor(nRows / 2)) sectionPos[part] = { x, y }
            }
            seats.push(...rowSeats)
            rows.push({ zone: zoneKey, label, seats: rowSeats })
        }
        sectionPos.forEach((p, i) => {
            if (p) sections.push({ id: `${zi + 1}${pad2(sectionBase + i + 1)}`, zone: zoneKey, x: p.x + (colsPerPart(cols) * SP) / 2 - SP / 2, y: p.y })
        })
        void width
        return nRows * ROW_GAP
    }

    let cursorY = 22
    def.zones.forEach((zone, zi) => {
        const isFlank = zi === 0 && def.zones.length >= 2
        if (isFlank) {
            // Zone la plus chère : deux blocs de chaque côté de la scène
            const left = Math.ceil(zone.count / 2)
            const right = zone.count - left
            const cols = Math.max(3, Math.min(zone.perRow, 10))
            addBlock(zone.key, zi, left, cols, -12 - (cols - 1) * SP, 4, 0)
            if (right > 0) addBlock(zone.key, zi, right, cols, 12, 4, 1)
        } else {
            const cols = Math.max(4, zone.perRow)
            const left = -((cols - 1) * SP + (cols > 34 ? 3.6 : cols > 16 ? 1.8 : 0)) / 2
            const h = addBlock(zone.key, zi, zone.count, cols, left, cursorY, 0)
            cursorY += h + 2.5
        }
    })
    return finish("concert", seats, rows, sections, decor)
}

// ───────────────────────── Théâtre / cinéma / ancien plan : rangées empilées ─────────────────────────
function legacyRows(def: SeatMapDef): SeatRow[] {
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
                seats: Array.from({ length: n }, (_, i) => ({ id: `${label}-${i + 1}`, zone: zone.key, row: label, number: i + 1 })),
            })
            remaining -= n
        }
    }
    return rows
}

function buildStacked(def: SeatMapDef): Venue {
    const base = legacyRows(def)
    const curve = def.template === "theatre" ? 1.6 : def.template === "arene" ? 2.4 : 0
    const widest = Math.max(...base.map((r) => r.seats.length))
    const seats: VenueSeat[] = []
    const rows: SeatRow[] = []
    let y = 10
    base.forEach((row, i) => {
        if (i > 0 && base[i - 1].zone !== row.zone) y += 1.6
        const n = row.seats.length
        const center = (n - 1) / 2
        const aisleAfter = n >= 12 ? Math.floor(n / 2) : -1
        const rowSeats: VenueSeat[] = row.seats.map((s, j) => {
            const dy = curve && center > 0 ? curve * Math.pow((j - center) / center, 2) : 0
            const aisle = aisleAfter < 0 ? 0 : j >= aisleAfter ? 0.9 : -0.9
            return { ...s, x: (j - center) * SP + aisle, y: y + dy, section: "" }
        })
        seats.push(...rowSeats)
        rows.push({ zone: row.zone, label: row.label, seats: rowSeats })
        y += ROW_GAP
    })
    const w = Math.max(14, widest * SP * 0.7)
    const decor: VenueDecor[] =
        def.template === "cinema"
            ? [{ type: "rect", x: 0, y: 4, w, h: 0.8, color: "#c9d6ea" }, { type: "label", x: 0, y: 6.4, w: 10, h: 2, color: "#00000000", text: "ÉCRAN", textColor: "#8fa3c4", size: 1.3 }]
            : def.template === "arene"
              ? [{ type: "ellipse", x: 0, y: 3, w: 9, h: 9, color: "#22375a", text: "RING", textColor: "#e8f0ff", size: 1.5 }]
              : [{ type: "rect", x: 0, y: 4, w, h: 5, color: "#22375a", text: "SCÈNE", textColor: "#e8f0ff", size: 1.6 }]
    return finish(def.template, seats, rows, [], decor)
}

function finish(template: SeatTemplate, seats: VenueSeat[], rows: SeatRow[], sections: VenueSection[], decor: VenueDecor[]): Venue {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    const grow = (x: number, y: number, hw = 0, hh = 0) => {
        minX = Math.min(minX, x - hw); maxX = Math.max(maxX, x + hw)
        minY = Math.min(minY, y - hh); maxY = Math.max(maxY, y + hh)
    }
    seats.forEach((s) => grow(s.x, s.y, 0.6, 0.6))
    decor.forEach((d) => grow(d.x, d.y, d.w / 2, d.h / 2))
    if (!isFinite(minX)) { minX = -10; maxX = 10; minY = -10; maxY = 10 }
    return { template, seats, rows, sections, decor, bounds: { minX: minX - 2, maxX: maxX + 2, minY: minY - 2, maxY: maxY + 2 } }
}

/** Construit le plan complet (positions des sièges, décor, sections) à partir du JSON de l'événement. */
export function buildVenue(def: SeatMapDef): Venue {
    if (def.template === "arena") return buildArena(def)
    if (def.template === "concert") return buildConcert(def)
    return buildStacked(def)
}

/** Rangées de sièges de l'événement : base de l'identification des places (ex. « C-12 »). */
export function buildRows(def: SeatMapDef): SeatRow[] {
    if (def.template === "arena" || def.template === "concert") return buildVenue(def).rows
    return legacyRows(def)
}

export function seatLookup(def: SeatMapDef): Map<string, SeatInfo> {
    const map = new Map<string, SeatInfo>()
    for (const row of buildRows(def)) for (const s of row.seats) map.set(s.id, s)
    return map
}
