import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase"

// Client serveur : ne plante plus la construction si la clé est absente
const supabase = createServerClient()

// POST - Marquer toutes les notifications comme lues
export async function POST() {
    try {
        const { error } = await supabase
            .from("admin_notifications")
            .update({ is_read: true })
            .eq("is_read", false)

        if (error) throw error

        return NextResponse.json({ success: true })
    } catch (error: any) {
        console.error("[Mark All Read] Error:", error)
        return NextResponse.json(
            { success: false, error: error.message },
            { status: 500 }
        )
    }
}
