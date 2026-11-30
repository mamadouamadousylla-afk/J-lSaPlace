"use client"

import { useParams, useRouter, useSearchParams } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"
import { ArrowLeft, CreditCard, Smartphone, CheckCircle2, Lock, MessageCircle, Mail, Info } from "lucide-react"
import { formatPrice, cn } from "@/lib/utils"
import { useState, useEffect } from "react"
import { supabase } from "@/lib/supabase"

const paymentMethods = [
    { id: "wave", name: "Wave", color: "bg-[#00AEEF]", textColor: "text-white", logo: "/wave-logo.png" },
    { id: "orange", name: "Orange Money", color: "bg-[#FF6600]", textColor: "text-white", logo: "/om-logo.png" },
    { id: "free", name: "Free Money", color: "bg-[#ED1C24]", textColor: "text-white", logo: "/free-logo.png" },
]

export default function PaymentPage() {
    const params = useParams()
    const router = useRouter()
    const searchParams = useSearchParams()
    const [selectedMethod, setSelectedMethod] = useState(paymentMethods[0])
    const [isLoading, setIsLoading] = useState(false)
    const [isSuccess, setIsSuccess] = useState(false)
    const [eventData, setEventData] = useState<any>(null)
    const [user, setUser] = useState<any>(null)
    
    // Nouveaux états pour le canal de réception et les informations
    const [receptionChannel, setReceptionChannel] = useState<'whatsapp' | 'email'>('whatsapp')
    const [buyerName, setBuyerName] = useState('')
    const [buyerPhone, setBuyerPhone] = useState('')
    const [buyerEmail, setBuyerEmail] = useState('')

    const eventId = params.id as string
    
    // Parse multiple categories from URL (format: "vip:2,tribune:1,pelouse:3")
    const catsParam = searchParams.get("cats") || ""
    const ticketCategories = catsParam
        .split(",")
        .filter(Boolean)
        .map(cat => {
            const [catId, qty] = cat.split(":")
            return { catId: catId || "vip", qty: parseInt(qty || "1") }
        })
    
    // Fallback to old single category format for compatibility
    const legacyQty = parseInt(searchParams.get("qty") || "1")
    const legacyCatId = searchParams.get("cat") || "vip"
    
    // Use new format if available, otherwise fallback to old
    const finalCategories = ticketCategories.length > 0 
        ? ticketCategories 
        : [{ catId: legacyCatId, qty: legacyQty }]

    // Calculate total price across all categories
    const calculateTotal = () => {
        if (!eventData) return 0
        let total = 0
        finalCategories.forEach(({ catId, qty }) => {
            const pricing = eventData.pricing || {}
            let price = pricing[catId]
            
            // Fallback to old columns
            if (price === undefined) {
                if (catId.toLowerCase() === "vip") price = eventData.price_vip || 15000
                else if (catId.toLowerCase() === "tribune") price = eventData.price_tribune || 5000
                else price = eventData.price_pelouse || 2000
            }
            
            total += (price || 0) * qty
        })
        return total
    }

    const total = calculateTotal()

    // Load event data and user
    useEffect(() => {
        async function loadData() {
            // Get current user
            const { data: { user } } = await supabase.auth.getUser()
            setUser(user)

            // Get event data
            if (eventId) {
                const { data } = await supabase
                    .from("events")
                    .select("*")
                    .eq("id", eventId)
                    .single()
                setEventData(data)
            }
        }
        loadData()
    }, [eventId])

    const handlePayment = async () => {
        setIsLoading(true)

        // Simulate payment processing
        setTimeout(async () => {
            try {
                // Get current user
                const { data: { user } } = await supabase.auth.getUser()

                const allTickets = []
                
                // Create tickets for each category
                for (const { catId, qty } of finalCategories) {
                    // Get zone label matching the category
                    const pricingLabels = eventData?.pricing_labels || {}
                    const zoneLabel = pricingLabels[catId] || catId.toUpperCase()

                    const zoneSanitized = zoneLabel
                        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                        .replace(/\s+/g, "-")
                        .toUpperCase()

                    // Get price for this category
                    const pricing = eventData?.pricing || {}
                    let price = pricing[catId]
                    
                    // Fallback to old columns
                    if (price === undefined) {
                        if (catId.toLowerCase() === "vip") price = eventData.price_vip || 15000
                        else if (catId.toLowerCase() === "tribune") price = eventData.price_tribune || 5000
                        else price = eventData.price_pelouse || 2000
                    }

                    if (user) {
                        // Logged in user - create tickets with user_id
                        for (let i = 0; i < qty; i++) {
                            const qrCode = `JSP-${new Date().getFullYear()}-${Math.floor(Math.random() * 9000) + 1000}-${zoneSanitized}-${i + 1}`

                            const { data: ticket, error } = await supabase
                                .from("tickets")
                                .insert({
                                    user_id: user.id,
                                    event_id: eventId,
                                    zone: catId.toUpperCase(),
                                    quantity: 1,
                                    total_price: price,
                                    qr_code: qrCode,
                                    payment_ref: `PAY-${Date.now()}-${catId}-${i}`,
                                    payment_method: selectedMethod.id,
                                    status: "confirmed",
                                    buyer_name: user.user_metadata?.full_name || buyerName || null,
                                    buyer_phone: receptionChannel === 'whatsapp' ? (buyerPhone || user.phone || null) : (user.phone || null),
                                    buyer_email: receptionChannel === 'email' ? (buyerEmail || user.email || null) : (user.email || null),
                                    seat_number: `${String.fromCharCode(65 + Math.floor(Math.random() * 10))}-${String(Math.floor(Math.random() * 100) + 1)}`,
                                    seat_type: zoneLabel
                                })
                                .select()
                                .single()

                            if (error) {
                                console.error("Error creating ticket:", error)
                            } else {
                                allTickets.push(ticket)
                                
                                // Envoi WhatsApp automatique
                                if (receptionChannel === 'whatsapp') {
                                    const phoneToSend = buyerPhone || user.phone
                                    if (phoneToSend) {
                                        fetch('/api/tickets/send', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({
                                                ticket: {
                                                    id: ticket.qr_code,
                                                    title: eventData?.title || "Événement",
                                                    date: eventData?.date || "",
                                                    time: eventData?.time || "",
                                                    location: eventData?.location || "",
                                                    category: eventData?.category || "SPORT",
                                                    zone: ticket.zone,
                                                    row: String.fromCharCode(65 + Math.floor(Math.random() * 10)),
                                                    seat: String(Math.floor(Math.random() * 100) + 1),
                                                },
                                                phone: phoneToSend,
                                                channel: 'whatsapp'
                                            })
                                        }).catch(e => console.error("Erreur d'envoi WhatsApp:", e))
                                    }
                                }
                            }
                        }
                    } else {
                        // Guest checkout - create tickets without user_id
                        for (let i = 0; i < qty; i++) {
                            const qrCode = `JSP-${new Date().getFullYear()}-${Math.floor(Math.random() * 9000) + 1000}-${zoneSanitized}-${i + 1}`

                            const { data: ticket, error } = await supabase
                                .from("tickets")
                                .insert({
                                    user_id: null, // Guest purchase
                                    event_id: eventId,
                                    zone: catId.toUpperCase(),
                                    quantity: 1,
                                    total_price: price,
                                    qr_code: qrCode,
                                    payment_ref: `PAY-${Date.now()}-${catId}-${i}`,
                                    payment_method: selectedMethod.id,
                                    status: "confirmed",
                                    buyer_name: buyerName || "Acheteur invité",
                                    buyer_phone: receptionChannel === 'whatsapp' ? buyerPhone : (localStorage.getItem("guest_phone") || null),
                                    buyer_email: receptionChannel === 'email' ? buyerEmail : null,
                                    seat_number: `${String.fromCharCode(65 + Math.floor(Math.random() * 10))}-${String(Math.floor(Math.random() * 100) + 1)}`,
                                    seat_type: zoneLabel
                                })
                                .select()
                                .single()

                            if (!error && ticket) {
                                allTickets.push(ticket)

                                // Envoi WhatsApp automatique (invité)
                                if (receptionChannel === 'whatsapp') {
                                    const phoneToSend = buyerPhone || localStorage.getItem("guest_phone")
                                    if (phoneToSend) {
                                        fetch('/api/tickets/send', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({
                                                ticket: {
                                                    id: ticket.qr_code,
                                                    title: eventData?.title || "Événement",
                                                    date: eventData?.date || "",
                                                    time: eventData?.time || "",
                                                    location: eventData?.location || "",
                                                    category: eventData?.category || "SPORT",
                                                    zone: ticket.zone,
                                                    row: String.fromCharCode(65 + Math.floor(Math.random() * 10)),
                                                    seat: String(Math.floor(Math.random() * 100) + 1),
                                                },
                                                phone: phoneToSend,
                                                channel: 'whatsapp'
                                            })
                                        }).catch(e => console.error("Erreur d'envoi WhatsApp:", e))
                                    }
                                }
                            }
                        }
                    }
                }

                // Save guest info to localStorage for display
                if (allTickets.length > 0 && !user) {
                    localStorage.setItem("guest_tickets", JSON.stringify(allTickets))
                }

                // Create payment record (if logged in)
                if (user) {
                    const fee = Math.round(total * 0.03) // 3% fee
                    await supabase
                        .from("payments")
                        .insert({
                            user_id: user.id,
                            event_id: eventId,
                            ticket_id: allTickets[0]?.id,
                            amount: total,
                            fee: fee,
                            payment_method: selectedMethod.id,
                            status: "completed",
                            phone_number: user.phone || null,
                            payment_reference: `REF-${Date.now()}`,
                            metadata: {
                                event_title: eventData?.title,
                                categories: finalCategories,
                                total_tickets: allTickets.length
                            }
                        })
                }

                setIsLoading(false)
                setIsSuccess(true)

                // Build redirect URL with all categories
                const catsParam = finalCategories
                    .map(({ catId, qty }) => `${catId}:${qty}`)
                    .join(',')
                
                setTimeout(() => {
                    if (user) {
                        router.push(`/mon-compte/tickets?id=${eventId}&cats=${catsParam}`)
                    } else {
                        router.push(`/mon-compte/tickets?id=${eventId}&cats=${catsParam}&guest=true`)
                    }
                }, 3000)
            } catch (error) {
                console.error("Payment processing error:", error)
                setIsLoading(false)
            }
        }, 2000)
    }

    return (
        <div className="flex flex-col min-h-screen p-6 pt-16 space-y-8 bg-white">
            <div className="flex items-center gap-4">
                <button onClick={() => router.back()} className="p-2 rounded-full bg-gray-100 shadow-sm text-gray-700">
                    <ArrowLeft className="w-6 h-6" />
                </button>
                <h1 className="text-2xl font-poppins font-bold text-gray-900">Paiement Sécurisé</h1>
            </div>

            {/* Recap */}
            <div className="bg-white rounded-[2rem] p-6 shadow-lg border border-gray-200 space-y-4">
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-xs text-gray-400 font-bold uppercase tracking-wider">Récapitulatif</p>
                        <h2 className="font-bold text-lg text-gray-900">{eventData?.title || "Chargement..."}</h2>
                        <div className="space-y-1">
                            {finalCategories.map(({ catId, qty }) => (
                                <p key={catId} className="text-sm text-gray-500">
                                    {qty}x Ticket {eventData?.pricing_labels?.[catId] || catId.toUpperCase()}
                                </p>
                            ))}
                        </div>
                    </div>
                    <div className="text-right">
                        <p className="font-poppins font-bold text-2xl text-secondary">{formatPrice(total)}</p>
                    </div>
                </div>
            </div>

            {/* Payment Methods */}
            <div className="space-y-4">
                <h3 className="font-poppins font-bold px-2 flex items-center gap-2 text-gray-900">
                    <Smartphone className="w-5 h-5 text-primary" />
                    Mode de paiement
                </h3>
                <div className="grid grid-cols-1 gap-3">
                    {paymentMethods.map((method) => (
                        <button
                            key={method.id}
                            onClick={() => setSelectedMethod(method)}
                            className={cn(
                                "flex items-center justify-between p-5 rounded-[2rem] transition-all border-2",
                                selectedMethod.id === method.id
                                    ? "border-primary bg-primary/10"
                                    : "border-gray-200 bg-gray-50"
                            )}
                        >
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl flex items-center justify-center overflow-hidden p-2 bg-white">
                                    <img src={method.logo} alt={method.name} className="w-full h-full object-contain" />
                                </div>
                                <span className="font-bold text-gray-900">{method.name}</span>
                            </div>
                            {selectedMethod.id === method.id && (
                                <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center">
                                    <CheckCircle2 className="w-4 h-4 text-white" />
                                </div>
                            )}
                        </button>
                    ))}
                </div>
            </div>

            {/* Reception Channel */}
            <div className="space-y-4">
                <h3 className="font-poppins font-bold px-2 text-gray-900">Canal de réception :</h3>
                <div className="space-y-3">
                    <button 
                        onClick={() => setReceptionChannel('whatsapp')}
                        className={cn(
                            "flex items-center gap-4 p-4 rounded-2xl border-2 text-left w-full transition-all",
                            receptionChannel === 'whatsapp' 
                                ? "border-green-300 bg-green-50" 
                                : "border-gray-200 bg-white"
                        )}
                    >
                        <div className="w-12 h-12 rounded-xl flex flex-shrink-0 items-center justify-center bg-white shadow-sm border border-gray-100">
                            <MessageCircle className="w-6 h-6 text-green-500" />
                        </div>
                        <div>
                            <p className="font-bold text-gray-900 text-lg">WhatsApp</p>
                            <p className="text-sm text-gray-500">Recevez vos billets sur WhatsApp</p>
                        </div>
                    </button>

                    <button 
                        onClick={() => setReceptionChannel('email')}
                        className={cn(
                            "flex items-center gap-4 p-4 rounded-2xl border-2 text-left w-full transition-all",
                            receptionChannel === 'email' 
                                ? "border-primary bg-primary/5" 
                                : "border-gray-200 bg-white"
                        )}
                    >
                        <div className="w-12 h-12 rounded-xl flex flex-shrink-0 items-center justify-center bg-white shadow-sm border border-gray-100">
                            <Mail className="w-6 h-6 text-primary" />
                        </div>
                        <div>
                            <p className="font-bold text-gray-900 text-lg">Par email</p>
                            <p className="text-sm text-gray-500">Recevez vos billets par email</p>
                        </div>
                    </button>
                    
                    {receptionChannel === 'whatsapp' && (
                        <div className="p-4 rounded-xl bg-[#FFFDE7] flex gap-3 items-start border border-yellow-200">
                            <div className="bg-[#6B8EAC] rounded-md p-1 mt-0.5">
                                <Info className="w-4 h-4 text-white" />
                            </div>
                            <p className="text-sm text-gray-700">Renseignez un numéro WhatsApp actif pour la réception de votre commande.</p>
                        </div>
                    )}
                </div>
            </div>

            {/* User Info */}
            <div className="space-y-4">
                <h3 className="font-poppins font-bold px-2 text-gray-900">Vos informations</h3>
                <div className="space-y-3">
                    <input
                        type="text"
                        placeholder="Nom complet"
                        value={buyerName}
                        onChange={(e) => setBuyerName(e.target.value)}
                        className="w-full px-6 py-4 rounded-3xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 placeholder:text-gray-400"
                    />
                    {receptionChannel === 'whatsapp' ? (
                        <div className="flex gap-2">
                            <div className="w-20 px-4 py-4 rounded-3xl bg-gray-50 border border-gray-200 flex items-center justify-center font-bold text-gray-400">
                                +221
                            </div>
                            <input
                                type="tel"
                                placeholder="Numéro WhatsApp"
                                value={buyerPhone}
                                onChange={(e) => setBuyerPhone(e.target.value)}
                                className="flex-1 px-6 py-4 rounded-3xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 placeholder:text-gray-400"
                            />
                        </div>
                    ) : (
                        <input
                            type="email"
                            placeholder="Adresse email"
                            value={buyerEmail}
                            onChange={(e) => setBuyerEmail(e.target.value)}
                            className="w-full px-6 py-4 rounded-3xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 placeholder:text-gray-400"
                        />
                    )}
                </div>
            </div>

            {/* Security Disclaimer */}
            <div className="flex items-center gap-2 justify-center text-gray-400 text-xs">
                <Lock className="w-3 h-3" />
                Paiement crypté et 100% sécurisé
            </div>

            {/* Action Button */}
            <div className="pt-4">
                <button
                    onClick={handlePayment}
                    disabled={isLoading || isSuccess}
                    className={cn(
                        "button-gnudem w-full py-5 text-xl font-bold transition-all flex items-center justify-center gap-3",
                        isLoading ? "bg-gray-400 cursor-not-allowed" : "bg-primary text-white shadow-primary/20"
                    )}
                >
                    {isLoading ? (
                        <div className="w-6 h-6 border-4 border-white border-t-transparent rounded-full animate-spin" />
                    ) : isSuccess ? (
                        "Succès !"
                    ) : (
                        `Payer ${formatPrice(total)}`
                    )}
                </button>
            </div>

            {/* Success Modal Overlay */}
            <AnimatePresence>
                {isSuccess && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="fixed inset-0 z-[100] bg-primary flex flex-col items-center justify-center p-8 text-center"
                    >
                        <motion.div
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={{ type: "spring", damping: 10 }}
                            className="w-32 h-32 rounded-full bg-white flex items-center justify-center mb-8"
                        >
                            <CheckCircle2 className="w-20 h-20 text-primary" />
                        </motion.div>
                        <h2 className="text-4xl font-poppins font-bold text-white mb-4">Waaw ! Jërejëf !</h2>
                        <p className="text-white/80 text-lg mb-8">Votre paiement a été validé. Redirection vers vos tickets...</p>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}
