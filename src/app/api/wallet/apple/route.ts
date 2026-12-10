import { NextRequest, NextResponse } from "next/server"
import { PKPass } from "passkit-generator"
import { WALLET_IMAGES } from "@/lib/wallet-assets"
import { appleConfig, loadWalletTicket } from "@/lib/wallet"

export const runtime = "nodejs"

// GET /api/wallet/apple?code=<qr_code>  ->  fichier .pkpass (s'ouvre directement dans Apple Wallet sur iPhone)
export async function GET(request: NextRequest) {
    const { ok, cfg } = appleConfig()
    if (!ok) {
        return NextResponse.json({ error: "Apple Wallet n'est pas configuré" }, { status: 501 })
    }

    const code = request.nextUrl.searchParams.get("code") || ""
    const ticket = await loadWalletTicket(code)
    if (!ticket) {
        return NextResponse.json({ error: "Billet introuvable" }, { status: 404 })
    }

    try {
        const buffers: Record<string, Buffer> = {}
        for (const [name, b64] of Object.entries(WALLET_IMAGES)) buffers[name] = Buffer.from(b64, "base64")

        const pass = new PKPass(
            buffers,
            {
                wwdr: cfg.wwdr,
                signerCert: cfg.signerCert,
                signerKey: cfg.signerKey,
                signerKeyPassphrase: cfg.signerKeyPassphrase,
            },
            {
                formatVersion: 1,
                passTypeIdentifier: cfg.passTypeIdentifier,
                teamIdentifier: cfg.teamIdentifier,
                serialNumber: ticket.code,
                organizationName: "Jël Sa Place",
                description: `Billet ${ticket.title}`,
                logoText: "Jël Sa Place",
                backgroundColor: "rgb(26, 26, 26)",
                foregroundColor: "rgb(255, 255, 255)",
                labelColor: "rgb(255, 215, 0)",
            }
        )

        pass.type = "eventTicket"
        pass.primaryFields.push({ key: "event", label: "ÉVÉNEMENT", value: ticket.title })
        pass.secondaryFields.push(
            { key: "date", label: "DATE", value: ticket.dateLabel },
            { key: "time", label: "HEURE", value: ticket.time || "—" }
        )
        pass.auxiliaryFields.push({ key: "zone", label: "ZONE", value: ticket.zone })
        if (ticket.seat) pass.auxiliaryFields.push({ key: "seat", label: "PLACE", value: ticket.seat })

        pass.backFields.push(
            { key: "venue", label: "Lieu", value: [ticket.location, ticket.address].filter(Boolean).join(" — ") || "—" },
            ...(ticket.holderName ? [{ key: "holder", label: "Titulaire", value: ticket.holderName }] : []),
            { key: "ref", label: "Référence", value: ticket.code },
            { key: "help", label: "Entrée", value: "Présentez ce QR code à l'entrée. Un billet = une entrée." }
        )

        pass.setBarcodes({ format: "PKBarcodeFormatQR", message: ticket.code, messageEncoding: "iso-8859-1", altText: ticket.code.slice(0, 16) })

        // Rappel automatique sur l'écran de verrouillage le jour J, et à l'approche du lieu
        if (ticket.startsAt) {
            pass.setRelevantDate(ticket.startsAt)
            pass.setExpirationDate(new Date(ticket.startsAt.getTime() + 24 * 3600 * 1000))
        }
        if (ticket.latitude !== null && ticket.longitude !== null) {
            pass.setLocations({
                latitude: ticket.latitude,
                longitude: ticket.longitude,
                relevantText: `${ticket.title} — votre billet est prêt`,
            })
        }

        const file = pass.getAsBuffer()
        return new NextResponse(new Uint8Array(file), {
            headers: {
                "Content-Type": "application/vnd.apple.pkpass",
                "Content-Disposition": `attachment; filename="billet-${ticket.code.slice(0, 12)}.pkpass"`,
                "Cache-Control": "no-store",
            },
        })
    } catch (err) {
        console.error("Erreur génération pass Apple Wallet:", err)
        return NextResponse.json({ error: "Impossible de générer le pass" }, { status: 500 })
    }
}
