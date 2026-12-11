import { NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase"

// Client serveur : ne plante plus la construction si la clé est absente
const supabase = createServerClient()

// PATCH - Marquer une notification comme lue
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params
        const { is_read } = await request.json()

        const { error } = await supabase
            .from("admin_notifications")
            .update({ is_read })
            .eq("id", id)

        if (error) throw error

        return NextResponse.json({ success: true })
    } catch (error: any) {
        console.error("[PATCH Notification] Error:", error)
        return NextResponse.json(
            { success: false, error: error.message },
            { status: 500 }
        )
    }
}

// DELETE - Supprimer une notification
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params

        const { error } = await supabase
            .from("admin_notifications")
            .delete()
            .eq("id", id)

        if (error) throw error

        return NextResponse.json({ success: true })
    } catch (error: any) {
        console.error("[DELETE Notification] Error:", error)
        return NextResponse.json(
            { success: false, error: error.message },
            { status: 500 }
        )
    }
}
