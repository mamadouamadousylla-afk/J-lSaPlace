import { NextResponse } from "next/server"
import { appleConfig, googleConfig } from "@/lib/wallet"

// Indique à l'interface quels portefeuilles sont configurés (les boutons sont masqués sinon).
export async function GET() {
    return NextResponse.json({ apple: appleConfig().ok, google: googleConfig().ok })
}
