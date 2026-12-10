import { createServerClient } from "@/lib/supabase"

/** Données nécessaires pour fabriquer un pass (Apple ou Google). */
export interface WalletTicket {
    code: string // qr_code, sert d'identifiant unique du pass
    eventId: string
    title: string
    dateLabel: string
    time: string
    location: string
    address: string
    zone: string
    seat: string
    holderName: string
    startsAt: Date | null
    latitude: number | null
    longitude: number | null
}

const MONTHS: Record<string, number> = {
    janvier: 0, février: 1, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5,
    juillet: 6, août: 7, aout: 7, septembre: 8, octobre: 9, novembre: 10, décembre: 11, decembre: 11,
}

/** "14 mars 2026" + "20:00" -> Date (Dakar = UTC+0). null si illisible. */
export function parseEventDate(date: string, time: string): Date | null {
    if (!date) return null
    let y: number, m: number, d: number
    const iso = date.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) {
        y = +iso[1]; m = +iso[2] - 1; d = +iso[3]
    } else {
        const fr = date.trim().toLowerCase().match(/(\d{1,2})\s+([a-zéèûô]+)\s+(\d{4})/)
        if (!fr || MONTHS[fr[2]] === undefined) return null
        d = +fr[1]; m = MONTHS[fr[2]]; y = +fr[3]
    }
    const t = (time || "").match(/(\d{1,2})\s*[:hH]\s*(\d{2})?/)
    const hh = t ? +t[1] : 20
    const mm = t && t[2] ? +t[2] : 0
    const result = new Date(Date.UTC(y, m, d, hh, mm))
    return isNaN(result.getTime()) ? null : result
}

function env(name: string): string {
    return (process.env[name] || "").replace(/\\n/g, "\n").trim()
}

export function appleConfig() {
    const cfg = {
        passTypeIdentifier: env("APPLE_PASS_TYPE_ID"),
        teamIdentifier: env("APPLE_TEAM_ID"),
        wwdr: env("APPLE_WWDR_CERT"),
        signerCert: env("APPLE_SIGNER_CERT"),
        signerKey: env("APPLE_SIGNER_KEY"),
        signerKeyPassphrase: env("APPLE_SIGNER_KEY_PASSPHRASE") || undefined,
    }
    const ok = !!(cfg.passTypeIdentifier && cfg.teamIdentifier && cfg.wwdr && cfg.signerCert && cfg.signerKey)
    return { ok, cfg }
}

export function googleConfig() {
    const cfg = {
        issuerId: env("GOOGLE_WALLET_ISSUER_ID"),
        serviceAccountEmail: env("GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL"),
        privateKey: env("GOOGLE_WALLET_PRIVATE_KEY"),
    }
    return { ok: !!(cfg.issuerId && cfg.serviceAccountEmail && cfg.privateKey), cfg }
}

/** Charge un billet confirmé à partir de son code QR. */
export async function loadWalletTicket(code: string): Promise<WalletTicket | null> {
    if (!code || code.length > 200) return null
    const db = createServerClient()

    const { data: t } = await db
        .from("tickets")
        .select("id, event_id, zone, qr_code, seat_number, seat_type, buyer_name, status")
        .eq("qr_code", code)
        .maybeSingle()
    if (!t || t.status === "cancelled" || t.status === "pending") return null

    const { data: e } = await db.from("events").select("*").eq("id", t.event_id).maybeSingle()
    if (!e) return null

    const labels = (e.pricing_labels || {}) as Record<string, string>
    const zone = labels[String(t.zone).toLowerCase()] || labels[t.zone] || t.seat_type || String(t.zone)
    const seat = (t.seat_number || "").replace("-", " · ")

    return {
        code: t.qr_code,
        eventId: e.id,
        title: e.title,
        dateLabel: e.date,
        time: e.time || "",
        location: e.location || "",
        address: e.address || "",
        zone,
        seat,
        holderName: t.buyer_name || "",
        startsAt: parseEventDate(e.date, e.time),
        latitude: e.latitude ? Number(e.latitude) : null,
        longitude: e.longitude ? Number(e.longitude) : null,
    }
}
