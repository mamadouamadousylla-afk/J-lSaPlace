import { NextRequest, NextResponse } from "next/server"
import { createSign } from "crypto"
import { googleConfig, loadWalletTicket } from "@/lib/wallet"

export const runtime = "nodejs"

const b64url = (input: Buffer | string) =>
    Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")

const text = (value: string) => ({ defaultValue: { language: "fr-FR", value } })
const safeId = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, "_")

// GET /api/wallet/google?code=<qr_code>  ->  redirige vers « Ajouter à Google Wallet »
export async function GET(request: NextRequest) {
    const { ok, cfg } = googleConfig()
    if (!ok) {
        return NextResponse.json({ error: "Google Wallet n'est pas configuré" }, { status: 501 })
    }

    const code = request.nextUrl.searchParams.get("code") || ""
    const ticket = await loadWalletTicket(code)
    if (!ticket) {
        return NextResponse.json({ error: "Billet introuvable" }, { status: 404 })
    }

    const classId = `${cfg.issuerId}.${safeId(`event_${ticket.eventId}`)}`
    const objectId = `${cfg.issuerId}.${safeId(ticket.code)}`

    const eventClass: Record<string, unknown> = {
        id: classId,
        issuerName: "Jël Sa Place",
        reviewStatus: "UNDER_REVIEW",
        eventName: text(ticket.title),
        venue: { name: text(ticket.location || ticket.title), address: text(ticket.address || ticket.location || "Sénégal") },
        hexBackgroundColor: "#1A1A1A",
    }
    if (ticket.startsAt) {
        eventClass.dateTime = { start: ticket.startsAt.toISOString() }
    }

    const eventObject: Record<string, unknown> = {
        id: objectId,
        classId,
        state: "ACTIVE",
        barcode: { type: "QR_CODE", value: ticket.code, alternateText: ticket.code.slice(0, 16) },
        seatInfo: {
            ...(ticket.zone ? { section: text(ticket.zone) } : {}),
            ...(ticket.seat ? { seat: text(ticket.seat) } : {}),
        },
        ...(ticket.holderName ? { ticketHolderName: ticket.holderName } : {}),
    }

    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
    const claims = b64url(
        JSON.stringify({
            iss: cfg.serviceAccountEmail,
            aud: "google",
            typ: "savetowallet",
            iat: Math.floor(Date.now() / 1000),
            origins: [],
            payload: { eventTicketClasses: [eventClass], eventTicketObjects: [eventObject] },
        })
    )

    try {
        const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(cfg.privateKey)
        return NextResponse.redirect(`https://pay.google.com/gp/v/save/${header}.${claims}.${b64url(signature)}`)
    } catch (err) {
        console.error("Erreur génération lien Google Wallet:", err)
        return NextResponse.json({ error: "Impossible de générer le lien" }, { status: 500 })
    }
}
