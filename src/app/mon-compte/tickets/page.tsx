"use client"

import { useState, Suspense, useEffect, useRef } from "react"
import { motion } from "framer-motion"
import { ChevronLeft, Bell, Ticket, History, Calendar, Lock } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import DynamicTicket, { DynamicTicketProps } from "@/components/shared/DynamicTicket"
import { supabase } from "@/lib/supabase"
import AuthModal from "@/components/shared/AuthModal"
import WalletButtons from "@/components/shared/WalletButtons"

interface TicketData extends DynamicTicketProps {
    status: "upcoming" | "past"
    downloaded?: boolean
    db_id?: string
}

function TicketsContent() {
    const router = useRouter()
    const searchParams = useSearchParams()

    const id = searchParams.get("id")
    const qty = searchParams.get("qty")
    const cat = searchParams.get("cat")
    const catsParam = searchParams.get("cats")

    const [activeTab, setActiveTab] = useState("active")
    const [displayTickets, setDisplayTickets] = useState<TicketData[]>([])
    const [loading, setLoading] = useState(true)
    const [user, setUser] = useState<any>(null)
    const [showAuthModal, setShowAuthModal] = useState(false)
    const processedPurchaseRef = useRef<string | null>(null)

    // Check authentication (optional - allows guest checkout)
    useEffect(() => {
        const checkAuth = () => {
            const stored = localStorage.getItem("user_session")
            if (stored) {
                try {
                    setUser(JSON.parse(stored))
                } catch {
                    setUser(null)
                }
            } else {
                setUser(null)
            }
        }
        checkAuth()
    }, [])

    useEffect(() => {
        async function loadTickets() {
            setLoading(true)
            
            // Load tickets from localStorage (for non-logged users or fallback)
            const saved = localStorage.getItem("sunulamb_tickets")
            let currentTickets: TicketData[] = saved ? JSON.parse(saved) : []

            // If user is logged in, also load tickets from Supabase
            if (user) {
                const userId = user.id
                const { data: dbTickets, error } = await supabase
                    .from("tickets")
                    .select(`
                        *,
                        events:event_id (*)
                    `)
                    .eq("user_id", userId)
                    .order("created_at", { ascending: false })

                if (dbTickets && !error) {
                    // Convert DB tickets to TicketData format
                    const formattedTickets: TicketData[] = dbTickets.map((t: any) => {
                        const labels = t.events?.pricing_labels || {}
                        const zoneKey = (t.zone || "").toLowerCase()
                        const zoneLabel = t.seat_type || labels[zoneKey] || labels[t.zone] || t.zone
                        const [rowPart, seatPart] = (t.seat_number || "").split("-")
                        return {
                            id: t.qr_code,
                            title: t.events?.title || "Événement",
                            date: t.events?.date || "",
                            time: t.events?.time || "",
                            location: t.events?.location || "",
                            category: t.events?.category || "SPORT",
                            zone: t.zone,
                            zoneLabel,
                            row: rowPart || String.fromCharCode(65 + Math.floor(Math.random() * 10)),
                            seat: seatPart || String(Math.floor(Math.random() * 100) + 1),
                            imageUrl: t.events?.image_url,
                            holderName: user.full_name || "Titulaire",
                            status: t.status === "confirmed" ? "upcoming" : "past",
                            downloaded: false,
                            db_id: t.id
                        }
                    })
                    
                    // Merge with local tickets (avoid duplicates)
                    const existingIds = new Set(currentTickets.map(t => t.id))
                    const newTickets = formattedTickets.filter(t => !existingIds.has(t.id))
                    currentTickets = [...newTickets, ...currentTickets]
                }
            }

            // If new purchase detected in URL (from payment flow) - works for both guests and logged users
            if (id && (catsParam || (qty && cat))) {
                const purchaseKey = `${id}-${catsParam || `${qty}-${cat}`}`
                if (processedPurchaseRef.current !== purchaseKey) {
                    processedPurchaseRef.current = purchaseKey

                    // Fetch event details from Supabase
                    const { data: eventData, error } = await supabase
                        .from("events")
                        .select("*")
                        .eq("id", id)
                        .single()

                    if (eventData) {
                        const categoryKey = (eventData.category || "SPORT").toUpperCase()
                        const { CATEGORY_CONFIG } = await import("@/components/shared/DynamicTicket")
                        const catConfig = CATEGORY_CONFIG[categoryKey]

                        const buyerInfo = typeof window !== "undefined" 
                            ? JSON.parse(localStorage.getItem("booking_buyer_info") || "{}")
                            : {}

                        // Parse categories from catsParam or fallback to cat/qty
                        const categoriesToProcess = catsParam 
                            ? catsParam.split(',').map(c => {
                                const [cName, cQty] = c.split(':')
                                return { cat: cName, qty: parseInt(cQty) || 1 }
                              })
                            : [{ cat: cat as string, qty: parseInt(qty || "1") }]

                        for (const { cat: currentCat, qty: currentQty } of categoriesToProcess) {
                            if (!currentCat || currentQty <= 0) continue

                            const rawZoneLabel = eventData.pricing_labels?.[currentCat.toLowerCase()] || 
                                              eventData.pricing_labels?.[currentCat] || 
                                              catConfig?.zoneLabels?.[currentCat.toLowerCase()]?.label || 
                                              currentCat.toUpperCase()
                            const zoneLabel = rawZoneLabel.trim()
                            const zoneSanitized = zoneLabel
                                .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                                .replace(/\s+/g, "-")
                                .toUpperCase()

                            const pricing = eventData.pricing || {}
                            const eventPrice = pricing[currentCat.toLowerCase()] || pricing[currentCat] || eventData.price_vip || 0

                            // Vérifier si le ticket a déjà été inséré par BookingModal dans les dernières 5 minutes
                            const { data: existingTickets } = await supabase
                                .from("tickets")
                                .select("id, qr_code, seat_number, seat_type")
                                .eq("event_id", id)
                                .eq("zone", currentCat)
                                .eq("status", "confirmed")
                                .gte("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString())

                            if (existingTickets && existingTickets.length > 0) {
                                // Ticket déjà inséré par BookingModal — afficher sans réinsérer
                                for (const dbTicket of existingTickets) {
                                    const [rowPart, seatPart] = (dbTicket.seat_number || "").split("-")
                                    const newTicket: TicketData = {
                                        id: dbTicket.qr_code,
                                        title: eventData.title,
                                        date: eventData.date,
                                        time: eventData.time,
                                        location: eventData.location,
                                        category: eventData.category || "SPORT",
                                        zone: currentCat,
                                        zoneLabel: dbTicket.seat_type || zoneLabel,
                                        row: rowPart || "A",
                                        seat: seatPart || "1",
                                        imageUrl: eventData.image_url,
                                        holderName: user?.full_name || buyerInfo.firstName || "Titulaire",
                                        status: "upcoming",
                                        downloaded: false,
                                        db_id: dbTicket.id
                                    }
                                    const exists = currentTickets.some((t: TicketData) => t.id === newTicket.id)
                                    if (!exists) {
                                        currentTickets = [newTicket, ...currentTickets]
                                    }
                                }
                            } else {
                                // Fallback : ticket non trouvé → insérer maintenant dans Supabase
                                for (let i = 0; i < currentQty; i++) {
                                    const qrCode = `JSP-${new Date().getFullYear()}-${Math.floor(Math.random() * 9000) + 1000}-${zoneSanitized}-${i + 1}`
                                    const row = String.fromCharCode(65 + Math.floor(Math.random() * 10))
                                    const seat = String(Math.floor(Math.random() * 100) + 1)
                                    
                                    const { data: dbTicket, error: ticketError } = await supabase
                                        .from("tickets")
                                        .insert({
                                            user_id: user?.id || null,
                                            event_id: id,
                                            zone: currentCat,
                                            quantity: 1,
                                            total_price: eventPrice,
                                            qr_code: qrCode,
                                            status: "confirmed",
                                            buyer_name: buyerInfo.firstName && buyerInfo.lastName
                                                ? `${buyerInfo.firstName} ${buyerInfo.lastName}`
                                                : user?.full_name || "Acheteur invité",
                                            buyer_phone: buyerInfo.whatsapp 
                                                ? `+221${buyerInfo.whatsapp}`
                                                : user?.phone || null,
                                            buyer_email: buyerInfo.email || user?.email || null,
                                            seat_number: `${row}-${seat}`,
                                            seat_type: zoneLabel
                                        })
                                        .select()
                                        .single()

                                    if (ticketError) {
                                        console.error("Erreur lors de la sauvegarde du ticket dans Supabase:", ticketError)
                                    }

                                    const newTicket: TicketData = {
                                        id: qrCode,
                                        title: eventData.title,
                                        date: eventData.date,
                                        time: eventData.time,
                                        location: eventData.location,
                                        category: eventData.category || "SPORT",
                                        zone: currentCat,
                                        zoneLabel,
                                        row,
                                        seat,
                                        imageUrl: eventData.image_url,
                                        holderName: user?.full_name || buyerInfo.firstName || "Titulaire",
                                        status: "upcoming",
                                        downloaded: false,
                                        db_id: dbTicket?.id
                                    }

                                    const exists = currentTickets.some((t: TicketData) => 
                                        t.title === newTicket.title && 
                                        t.zone === newTicket.zone && 
                                        t.date === newTicket.date &&
                                        t.seat === newTicket.seat
                                    )
                                    if (!exists) {
                                        currentTickets = [newTicket, ...currentTickets]
                                    }
                                }
                            }
                        }

                        localStorage.setItem("sunulamb_tickets", JSON.stringify(currentTickets))
                        
                        // Clean up URL parameters
                        router.replace("/mon-compte/tickets", { scroll: false })
                    }
                }
            }

            setDisplayTickets(currentTickets)
            setLoading(false)
        }

        loadTickets()
    }, [id, qty, cat, catsParam, user])

    // Handle download - mark ticket as downloaded and remove from active view
    const handleDownload = (ticketId: string) => {
        const saved = localStorage.getItem("sunulamb_tickets")
        if (saved) {
            const tickets: TicketData[] = JSON.parse(saved)
            const updatedTickets = tickets.map(t => 
                t.id === ticketId ? { ...t, downloaded: true } : t
            )
            localStorage.setItem("sunulamb_tickets", JSON.stringify(updatedTickets))
            setDisplayTickets(updatedTickets)
        }
    }

    // Filter tickets based on active tab
    const filteredTickets = displayTickets.filter(t => {
        if (activeTab === "active") {
            return !t.downloaded && t.status === "upcoming"
        }
        return t.status === activeTab
    })

    // ── NOT LOGGED IN: Check if coming from purchase flow ──
    // If user has tickets in localStorage or URL params, show tickets without requiring login
    const hasGuestTickets = displayTickets.length > 0 || (id && (catsParam || (qty && cat)))

    // ── Show tickets (logged in or guest with tickets) ──
    return (
        <div className="flex flex-col min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 pb-32">
            {/* Header with Jël Sa Place branding */}
            <header className="px-6 py-6 flex items-center justify-between bg-black sticky top-0 z-30">
                <button
                    onClick={() => router.back()}
                    className="p-3 rounded-full bg-white/10 border border-white/20"
                >
                    <ChevronLeft className="w-6 h-6 text-white" />
                </button>
                <div className="flex items-center gap-1">
                    <span className="text-xl font-black text-white">Jël</span>
                    <span className="text-xl font-black text-yellow-400">Sa</span>
                    <span className="text-xl font-black text-green-400">Place</span>
                </div>
                <div className="flex items-center gap-2">
                    {!user ? (
                        <button 
                            onClick={() => setShowAuthModal(true)}
                            className="px-4 py-2 bg-white/10 text-white text-sm font-bold rounded-full border border-white/20 hover:bg-white/20 transition-colors"
                        >
                            Se connecter
                        </button>
                    ) : (
                        <button className="p-3 rounded-full bg-white/10 border border-white/20 relative">
                            <Bell className="w-6 h-6 text-white" />
                            <span className="absolute top-3 right-3 w-2.5 h-2.5 bg-green-400 rounded-full border-2 border-black" />
                        </button>
                    )}
                </div>
            </header>

            {/* Guest banner - show if not logged in but has tickets */}
            {!user && hasGuestTickets && (
                <div className="mx-4 mt-4 p-4 bg-blue-50 border border-blue-200 rounded-2xl">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0">
                            <Lock className="w-5 h-5 text-blue-600" />
                        </div>
                        <div className="flex-1">
                            <p className="font-bold text-blue-900 text-sm">Achat sans compte</p>
                            <p className="text-blue-700 text-xs mt-0.5">
                                Vos billets sont sauvegardés sur cet appareil. Connectez-vous pour les sécuriser dans votre compte.
                            </p>
                            <button 
                                onClick={() => setShowAuthModal(true)}
                                className="mt-2 text-blue-600 text-xs font-bold hover:underline"
                            >
                                Créer un compte →
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div className="px-4 py-6 space-y-6">
                {/* Tabs - Only Active and History */}
                <div className="bg-gray-200 p-1.5 rounded-[1.5rem] flex">
                    <button
                        onClick={() => setActiveTab("active")}
                        className={`flex-1 py-3.5 rounded-[1.25rem] font-bold text-sm transition-all ${
                            activeTab === "active" 
                                ? "bg-green-500 text-white shadow-sm" 
                                : "text-gray-500"
                        }`}
                    >
                        Mes Billets
                    </button>
                    <button
                        onClick={() => setActiveTab("history")}
                        className={`flex-1 py-3.5 rounded-[1.25rem] font-bold text-sm transition-all ${
                            activeTab === "history" 
                                ? "bg-green-500 text-white shadow-sm" 
                                : "text-gray-500"
                        }`}
                    >
                        Historique
                    </button>
                </div>

                {/* Tickets List */}
                {loading ? (
                    <div className="flex items-center justify-center py-12">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500" />
                    </div>
                ) : activeTab === "active" ? (
                    // Active tickets (not downloaded)
                    filteredTickets.length > 0 ? (
                        <div className="space-y-8">
                            {filteredTickets.map((ticket) => (
                                <motion.div
                                    key={ticket.id}
                                    initial={{ opacity: 0, y: 20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.3 }}
                                >
                                    <DynamicTicket
                                        id={ticket.id}
                                        title={ticket.title}
                                        date={ticket.date}
                                        time={ticket.time}
                                        location={ticket.location}
                                        category={ticket.category}
                                        zone={ticket.zone}
                                        zoneLabel={ticket.zoneLabel}
                                        row={ticket.row}
                                        seat={ticket.seat}
                                        imageUrl={ticket.imageUrl}
                                        holderName={ticket.holderName}
                                        onDownload={() => handleDownload(ticket.id)}
                                    />
                                    <WalletButtons code={ticket.id} />
                                </motion.div>
                            ))}
                        </div>
                    ) : (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="bg-white rounded-[3rem] p-12 text-center space-y-6 border border-gray-100 shadow-sm"
                        >
                            <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center mx-auto">
                                <Ticket className="w-10 h-10 text-green-300" />
                            </div>
                            <div className="space-y-2">
                                <h3 className="text-xl font-bold text-gray-900">
                                    Aucun billet actif
                                </h3>
                                <p className="text-gray-500 text-sm font-medium px-4">
                                    Vous n'avez pas de billet en cours. Vos billets téléchargés sont dans l'historique.
                                </p>
                            </div>
                            <button
                                onClick={() => router.push('/evenements')}
                                className="px-8 py-3.5 bg-green-500 text-white font-bold rounded-2xl shadow-lg active:scale-95 transition-all text-sm"
                            >
                                Découvrir les événements
                            </button>
                        </motion.div>
                    )
                ) : (
                    // History view (downloaded tickets)
                    <div className="space-y-4">
                        <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
                            <div className="flex items-center gap-3 mb-4">
                                <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center">
                                    <History className="w-5 h-5 text-green-600" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-900">Historique d'achats</h3>
                                    <p className="text-xs text-gray-500">Vos billets téléchargés</p>
                                </div>
                            </div>
                            
                            {displayTickets.filter(t => t.downloaded).length > 0 ? (
                                <div className="space-y-3">
                                    {displayTickets
                                        .filter(t => t.downloaded)
                                        .map((ticket) => (
                                            <div 
                                                key={ticket.id}
                                                className="flex items-center gap-4 p-4 bg-gray-50 rounded-xl"
                                            >
                                                <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center flex-shrink-0">
                                                    <Calendar className="w-6 h-6 text-green-600" />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <h4 className="font-bold text-gray-900 text-sm truncate">
                                                        {ticket.title}
                                                    </h4>
                                                    <p className="text-xs text-gray-500">
                                                        {ticket.date} • {ticket.zone}
                                                    </p>
                                                    <p className="text-xs text-gray-400">
                                                        ID: {ticket.id}
                                                    </p>
                                                </div>
                                                <div className="text-right">
                                                    <span className="inline-flex items-center px-2 py-1 rounded-full bg-green-100 text-green-700 text-xs font-bold">
                                                        Téléchargé
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            ) : (
                                <div className="text-center py-8">
                                    <History className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                                    <p className="text-gray-500 text-sm">
                                        Aucun billet dans l'historique
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Auth Modal */}
            <AuthModal
                isOpen={showAuthModal}
                onClose={() => setShowAuthModal(false)}
                mode="login"
            />
        </div>
    )
}

export default function TicketsPage() {
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Chargement...</div>}>
            <TicketsContent />
        </Suspense>
    )
}
