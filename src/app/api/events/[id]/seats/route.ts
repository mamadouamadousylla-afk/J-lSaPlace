import { NextRequest, NextResponse } from "next/server"
import { createServerClient, hasServiceRoleKey } from "@/lib/supabase"
import { HOLD_MINUTES, MAX_SEATS_PER_ORDER, parseSeatMap } from "@/lib/seatmap"
import { seatLookup } from "@/lib/venues"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }
type Db = ReturnType<typeof createServerClient>

async function purgeExpired(db: Db, eventId: string) {
    await db
        .from("seat_reservations")
        .delete()
        .eq("event_id", eventId)
        .eq("status", "held")
        .lt("expires_at", new Date().toISOString())
}

/** Places déjà vendues par l'ancien système (billets existants avec une place enregistrée). */
async function soldFromTickets(db: Db, eventId: string): Promise<Set<string>> {
    const { data } = await db
        .from("tickets")
        .select("seat_number")
        .eq("event_id", eventId)
        .in("status", ["confirmed", "used"])
    return new Set((data || []).map((t: { seat_number: string | null }) => t.seat_number).filter(Boolean) as string[])
}

// GET /api/events/[id]/seats?token=...  ->  plan + places occupées
export async function GET(request: NextRequest, { params }: Ctx) {
    const { id } = await params
    const token = request.nextUrl.searchParams.get("token") || ""
    const db = createServerClient()

    const { data: event } = await db.from("events").select("id, seat_map").eq("id", id).maybeSingle()
    if (!event) return NextResponse.json({ error: "Événement introuvable" }, { status: 404 })

    const seatMap = parseSeatMap(event.seat_map)
    if (!seatMap) return NextResponse.json({ seat_map: null, taken: [], mine: [] })

    await purgeExpired(db, id)
    const { data: rows } = await db.from("seat_reservations").select("seat_id, status, hold_token").eq("event_id", id)

    const taken = new Set<string>()
    const mine: string[] = []
    for (const r of rows || []) {
        if (r.status === "held" && token && r.hold_token === token) mine.push(r.seat_id)
        else taken.add(r.seat_id)
    }
    for (const s of await soldFromTickets(db, id)) taken.add(s)

    return NextResponse.json({ seat_map: seatMap, taken: [...taken], mine })
}

// POST /api/events/[id]/seats  { action: "hold" | "release" | "confirm", token, seatIds }
export async function POST(request: NextRequest, { params }: Ctx) {
    const { id } = await params
    let body: { action?: string; token?: string; seatIds?: unknown }
    try {
        body = await request.json()
    } catch {
        return NextResponse.json({ error: "Requête invalide" }, { status: 400 })
    }

    const token = typeof body.token === "string" ? body.token : ""
    if (token.length < 8 || token.length > 100) {
        return NextResponse.json({ error: "Session invalide" }, { status: 400 })
    }

    const db = createServerClient()

    if (body.action === "release") {
        await db.from("seat_reservations").delete().eq("event_id", id).eq("hold_token", token).eq("status", "held")
        return NextResponse.json({ ok: true })
    }

    if (body.action !== "hold" && body.action !== "confirm") {
        return NextResponse.json({ error: "Action inconnue" }, { status: 400 })
    }

    const seatIds = Array.isArray(body.seatIds)
        ? [...new Set(body.seatIds.filter((s): s is string => typeof s === "string"))]
        : []
    if (seatIds.length === 0 || seatIds.length > MAX_SEATS_PER_ORDER) {
        return NextResponse.json({ error: `Choisissez entre 1 et ${MAX_SEATS_PER_ORDER} places` }, { status: 400 })
    }

    const { data: event } = await db.from("events").select("id, seat_map, status").eq("id", id).maybeSingle()
    const seatMap = event ? parseSeatMap(event.seat_map) : null
    if (!event || !seatMap) return NextResponse.json({ error: "Plan de salle indisponible" }, { status: 404 })
    if (event.status && event.status !== "published") {
        return NextResponse.json({ error: "Cet événement n'est plus en vente" }, { status: 409 })
    }

    const valid = seatLookup(seatMap)
    if (seatIds.some((s) => !valid.has(s))) {
        return NextResponse.json({ error: "Place inconnue" }, { status: 400 })
    }

    await purgeExpired(db, id)

    const sold = await soldFromTickets(db, id)
    const alreadySold = seatIds.filter((s) => sold.has(s))
    if (alreadySold.length > 0) {
        return NextResponse.json({ error: "Certaines places viennent d'être prises", conflicts: alreadySold }, { status: 409 })
    }

    const isConfirm = body.action === "confirm"
    const expiresAt = isConfirm ? null : new Date(Date.now() + HOLD_MINUTES * 60 * 1000).toISOString()
    const status = isConfirm ? "sold" : "held"

    // 1) On tente d'insérer. La clé primaire garantit qu'une place n'a qu'un seul preneur.
    const { data: inserted, error: insertError } = await db
        .from("seat_reservations")
        .upsert(
            seatIds.map((seat_id) => ({ event_id: id, seat_id, status, hold_token: token, expires_at: expiresAt })),
            { onConflict: "event_id,seat_id", ignoreDuplicates: true }
        )
        .select("seat_id")
    if (insertError) {
        console.error("Erreur réservation de places:", insertError.code, insertError.message)
        return NextResponse.json(
            {
                error: "Réservation impossible pour le moment",
                code: insertError.code || "inconnu",
                service_key: hasServiceRoleKey(),
                detail: String(insertError.message || "").slice(0, 160),
            },
            { status: 500 }
        )
    }

    const insertedIds = (inserted || []).map((r: { seat_id: string }) => r.seat_id)
    const insertedSet = new Set(insertedIds)
    const missing = seatIds.filter((s) => !insertedSet.has(s))

    // 2) Les places déjà présentes ne sont valides que si elles m'appartiennent.
    const conflicts: string[] = []
    if (missing.length > 0) {
        const { data: existing } = await db
            .from("seat_reservations")
            .select("seat_id, hold_token")
            .eq("event_id", id)
            .in("seat_id", missing)
        const owner = new Map((existing || []).map((r: { seat_id: string; hold_token: string }) => [r.seat_id, r.hold_token]))
        for (const seatId of missing) {
            if (owner.get(seatId) !== token) conflicts.push(seatId)
        }
    }

    if (conflicts.length > 0) {
        // On rend ce qu'on vient de prendre pour ne bloquer personne inutilement
        if (insertedIds.length > 0) {
            await db.from("seat_reservations").delete().eq("event_id", id).eq("hold_token", token).in("seat_id", insertedIds)
        }
        return NextResponse.json({ error: "Certaines places viennent d'être prises", conflicts }, { status: 409 })
    }

    // 3) Places que j'avais déjà : prolongation du blocage ou passage en « vendue »
    if (missing.length > 0) {
        await db
            .from("seat_reservations")
            .update({ status, expires_at: expiresAt })
            .eq("event_id", id)
            .eq("hold_token", token)
            .in("seat_id", missing)
    }

    // 4) Blocage : on libère les anciennes places de ce client qu'il n'a plus choisies
    if (!isConfirm) {
        const { data: mineHeld } = await db
            .from("seat_reservations")
            .select("seat_id")
            .eq("event_id", id)
            .eq("hold_token", token)
            .eq("status", "held")
        const stale = (mineHeld || []).map((r: { seat_id: string }) => r.seat_id).filter((s) => !seatIds.includes(s))
        if (stale.length > 0) {
            await db.from("seat_reservations").delete().eq("event_id", id).eq("hold_token", token).eq("status", "held").in("seat_id", stale)
        }
    }

    return NextResponse.json({ ok: true, expires_at: expiresAt })
}
