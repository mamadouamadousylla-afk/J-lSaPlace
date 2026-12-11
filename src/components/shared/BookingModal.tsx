"use client"

import { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { X, User, Minus, Plus, ArrowRight, ArrowLeft, Smartphone, CheckCircle2, AlertCircle, LogIn, MessageCircle, Mail, Info } from "lucide-react"
import { formatPrice, cn } from "@/lib/utils"
import { useRouter } from "next/navigation"
import { supabase } from "@/lib/supabase"
import { usePaymentSettings } from "@/context/SettingsContext"
import { useAuth } from "@/context/AuthContext"
import AuthModal from "./AuthModal"
import dynamic from "next/dynamic"
const SeatMap = dynamic(() => import("./VenueMap3D"), { ssr: false, loading: () => <div className="h-64 rounded-2xl bg-white/5 animate-pulse" /> })
import { MAX_SEATS_PER_ORDER, HOLD_MINUTES, parseSeatMap, type SeatInfo, type SeatMapDef } from "@/lib/seatmap"
import { seatLookup } from "@/lib/venues"

interface BookingModalProps {
    isOpen: boolean
    onClose: () => void
    event: {
        id: string
        title: string
        location: string
        date: string
        time: string
        imageUrl: string
        category?: string
        priceVip?: number
        priceTribune?: number
        pricePelouse?: number
    }
}

// Types de places par défaut (fallback si pas de données dynamiques)
const DEFAULT_SEAT_TYPES = [
    { label: "VIP", key: "vip", priceKey: "price_vip" },
    { label: "Tribune", key: "tribune", priceKey: "price_tribune" },
    { label: "Pelouse", key: "pelouse", priceKey: "price_pelouse" }
]

const allPaymentMethods = [
    { id: "wave", name: "Wave", logo: "/wave-logo.png" },
    { id: "orange", name: "Orange Money", logo: "/om-logo.png" },
    { id: "free", name: "Free Money", logo: "/free-logo.png" },
    { id: "card", name: "Carte Bancaire", logo: "" },
]

export default function BookingModal({ isOpen, onClose, event }: BookingModalProps) {
    const router = useRouter()
    const { payment } = usePaymentSettings()
    const { user, loading: authLoading } = useAuth()
    const [showAuthModal, setShowAuthModal] = useState(false)
    const [firstName, setFirstName] = useState("")
    const [lastName, setLastName] = useState("")
    const [whatsapp, setWhatsapp] = useState("")
    const [email, setEmail] = useState("")
    const [receptionChannel, setReceptionChannel] = useState<'whatsapp' | 'email'>('whatsapp')
    const [selectedPayment, setSelectedPayment] = useState("") // Aucun mode sélectionné par défaut
    const [showErrors, setShowErrors] = useState(false)
    const [step, setStep] = useState<1 | 2 | 3>(1)
    const [isSubmitting, setIsSubmitting] = useState(false)
    
    // Quantités de billets dynamiques
    const [ticketQuantities, setTicketQuantities] = useState<Record<string, number>>({})
    
    // Récupérer les infos complètes de l'événement depuis Supabase
    const [eventData, setEventData] = useState<any>(null)

    // Plan de salle (placement numéroté) — null si l'événement est en placement libre
    const [seatMap, setSeatMap] = useState<SeatMapDef | null>(null)
    const [takenSeats, setTakenSeats] = useState<Set<string>>(new Set())
    const [selectedSeats, setSelectedSeats] = useState<string[]>([])
    const [seatError, setSeatError] = useState<string | null>(null)
    const [isHolding, setIsHolding] = useState(false)
    const seatTokenRef = useRef("")
    const heldRef = useRef(false)
    
    // Disponibilité des places
    const [availability, setAvailability] = useState<Record<string, { total: number; sold: number; remaining: number; available: boolean; label: string; price: number }>>({})
    
    // Types de places dynamiques (construits à partir des données de l'événement)
    const [dynamicSeatTypes, setDynamicSeatTypes] = useState<{ label: string; key: string; price: number }[]>([])

    // Filtrer les méthodes de paiement selon les paramètres
    const paymentMethods = allPaymentMethods.filter(method => {
        if (method.id === 'wave') return payment.wave_enabled
        if (method.id === 'orange') return payment.orange_enabled
        if (method.id === 'free') return payment.free_enabled
        if (method.id === 'card') return payment.card_enabled
        return true
    })

    useEffect(() => {
        async function loadEventData() {
            if (!event.id) {
                console.error("ID d'événement manquant")
                return
            }
            
            const { data, error } = await supabase
                .from("events")
                .select("*")
                .eq("id", event.id)
                .single()

            if (error) {
                console.error("Erreur lors du chargement de l'événement:", error.message, error.code, error.details)
                return
            }

            if (data) {
                setEventData(data)
                setSeatMap(parseSeatMap(data.seat_map))
                
                // Construire les types de places dynamiquement à partir des données du promoteur
                const pricing = data.pricing || {}
                const pricingLabels = data.pricing_labels || {}
                
                if (Object.keys(pricing).length > 0) {
                    // Utiliser les données dynamiques définies par le promoteur
                    const types = Object.keys(pricing).map(key => ({
                        key,
                        label: pricingLabels[key] || key.toUpperCase(),
                        price: pricing[key] || 0
                    }))
                    setDynamicSeatTypes(types)
                    
                    // Initialiser les quantités à 0
                    const initialQuantities: Record<string, number> = {}
                    types.forEach(type => {
                        initialQuantities[type.key] = 0
                    })
                    setTicketQuantities(initialQuantities)
                } else {
                    // Fallback: utiliser les anciennes colonnes
                    const types = DEFAULT_SEAT_TYPES
                    setDynamicSeatTypes(types.map(t => ({
                        ...t,
                        price: data[t.priceKey] || 0
                    })))
                    
                    const initialQuantities: Record<string, number> = {}
                    types.forEach(type => {
                        initialQuantities[type.key] = 0
                    })
                    setTicketQuantities(initialQuantities)
                }
            }
            
            // Fetch availability
            try {
                const availRes = await fetch(`/api/events/${event.id}/availability`)
                if (availRes.ok) {
                    const availData = await availRes.json()
                    setAvailability(availData.availability || {})
                }
            } catch (e) {
                console.error("Erreur lors du chargement de la disponibilité:", e)
            }
        }

        if (isOpen && event.id) {
            loadEventData()
        }
    }, [event.id, isOpen])

    // Réinitialiser le formulaire quand le modal s'ouvre
    useEffect(() => {
        if (isOpen) {
            // Si l'utilisateur est connecté, pré-remplir ses infos
            if (user) {
                // @ts-ignore - user peut avoir user_metadata (Supabase) ou first_name directement (CustomUser)
                setFirstName(user.user_metadata?.first_name || user.first_name || "")
                // @ts-ignore
                setLastName(user.user_metadata?.last_name || user.last_name || "")
                setWhatsapp((user.phone || "").replace("+221", ""))
                // @ts-ignore
                setEmail(user.email || "")
            } else {
                setFirstName("")
                setLastName("")
                setWhatsapp("")
                setEmail("")
            }
            setShowErrors(false)
            setStep(1)
            setIsSubmitting(false)
            setSelectedSeats([])
            setSeatError(null)
            heldRef.current = false
            seatTokenRef.current =
                typeof crypto !== "undefined" && "randomUUID" in crypto
                    ? crypto.randomUUID()
                    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
        }
    }, [isOpen, user])

    // Recharger les places occupées (et retirer de ma sélection celles qui viennent d'être prises)
    const refreshSeats = useCallback(async () => {
        if (!event.id || !seatTokenRef.current) return
        try {
            const res = await fetch(`/api/events/${event.id}/seats?token=${encodeURIComponent(seatTokenRef.current)}`, { cache: "no-store" })
            if (!res.ok) return
            const data = await res.json()
            const taken = new Set<string>(data.taken || [])
            setTakenSeats(taken)
            setSelectedSeats(prev => prev.filter(s => !taken.has(s)))
        } catch (e) {
            console.error("Erreur chargement des places:", e)
        }
    }, [event.id])

    // Tant qu'on choisit sa place : mise à jour régulière du plan
    useEffect(() => {
        if (!isOpen || !seatMap || step !== 2) return
        refreshSeats()
        const timer = setInterval(refreshSeats, 8000)
        return () => clearInterval(timer)
    }, [isOpen, seatMap, step, refreshSeats])

    // Fermeture de la fenêtre : on libère les places bloquées
    useEffect(() => {
        if (isOpen || !heldRef.current) return
        heldRef.current = false
        fetch(`/api/events/${event.id}/seats`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "release", token: seatTokenRef.current }),
            keepalive: true,
        }).catch(() => {})
    }, [isOpen, event.id])

    // Obtenir les types de places (dynamiques ou fallback)
    const seatTypes = dynamicSeatTypes.length > 0 ? dynamicSeatTypes : DEFAULT_SEAT_TYPES.map(t => ({
        ...t,
        price: eventData?.[t.priceKey] || 0
    }))
    
    // Plan de salle : quantités déduites des places choisies (sinon, compteurs classiques)
    const seatIndex = useMemo(() => (seatMap ? seatLookup(seatMap) : null), [seatMap])
    const quantities = useMemo(() => {
        if (!seatIndex) return ticketQuantities
        const q: Record<string, number> = {}
        for (const id of selectedSeats) {
            const zone = seatIndex.get(id)?.zone
            if (zone) q[zone] = (q[zone] || 0) + 1
        }
        return q
    }, [seatIndex, selectedSeats, ticketQuantities])
    const zonesInfo = Object.fromEntries(seatTypes.map(t => [t.key, { label: t.label, price: t.price || 0 }]))

    // Calculer le total
    const total = seatTypes.reduce((sum, type) => {
        return sum + (quantities[type.key] || 0) * (type.price || 0)
    }, 0)

    // Nombre total de billets
    const totalTickets = Object.values(quantities).reduce((sum, qty) => sum + qty, 0)

    // Choisir / retirer une place sur le plan
    const toggleSeat = (seat: SeatInfo) => {
        setSeatError(null)
        if (selectedSeats.includes(seat.id)) {
            setSelectedSeats(selectedSeats.filter(s => s !== seat.id))
        } else if (selectedSeats.length >= MAX_SEATS_PER_ORDER) {
            setSeatError(`Maximum ${MAX_SEATS_PER_ORDER} places par commande`)
        } else {
            setSelectedSeats([...selectedSeats, seat.id])
        }
    }

    // Bloquer / confirmer les places côté serveur. Renvoie false si une place a été prise entre-temps.
    const claimSeats = async (action: "hold" | "confirm"): Promise<boolean> => {
        try {
            const res = await fetch(`/api/events/${event.id}/seats`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, token: seatTokenRef.current, seatIds: selectedSeats }),
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                heldRef.current = action === "hold"
                return true
            }
            if (res.status === 409 && Array.isArray(data.conflicts)) {
                setSelectedSeats(prev => prev.filter(s => !data.conflicts.includes(s)))
                setTakenSeats(prev => new Set([...prev, ...data.conflicts]))
                setSeatError("Certaines places viennent d'être prises. Choisissez-en d'autres.")
            } else {
                setSeatError(
                    `${data.error || "Réservation impossible pour le moment"}${data.code ? ` (code ${data.code})` : ""}` +
                        (data.service_key === false ? " — clé serveur Supabase absente" : data.service_key === true ? " — clé serveur présente" : "") +
                        (data.detail ? ` — ${data.detail}` : "")
                )
            }
        } catch {
            setSeatError("Connexion impossible. Réessayez.")
        }
        return false
    }

    // Validation par étape
    const isStep1Valid = () => {
        const isInfoValid = receptionChannel === 'whatsapp'
            ? (whatsapp.trim() !== "" && whatsapp.trim().length >= 9)
            : (email.trim() !== "" && email.includes('@'))

        return (
            firstName.trim() !== "" &&
            lastName.trim() !== "" &&
            isInfoValid
        )
    }

    const isStep2Valid = () => totalTickets > 0

    const isValid = () => isStep1Valid() && isStep2Valid() && selectedPayment !== ""

    // Mettre à jour la quantité d'un type de billet
    const updateQuantity = (key: string, delta: number) => {
        setTicketQuantities(prev => ({
            ...prev,
            [key]: Math.max(0, (prev[key] || 0) + delta)
        }))
    }

    if (!isOpen) return null

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                {/* Backdrop */}
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                />

                {/* Modal Content */}
                <motion.div
                    initial={{ y: 100, opacity: 0, scale: 0.95 }}
                    animate={{ y: 0, opacity: 1, scale: 1 }}
                    exit={{ y: 100, opacity: 0, scale: 0.95 }}
                    className="relative w-full max-w-lg bg-white rounded-[3rem] overflow-hidden shadow-2xl flex flex-col max-h-[95vh]"
                >
                    {/* Header */}
                    <div className="px-6 pt-6 pb-4 border-b border-gray-100 space-y-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                {step > 1 && (
                                    <button
                                        onClick={() => {
                                            setShowErrors(false)
                                            setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : 1))
                                        }}
                                        className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                                        aria-label="Étape précédente"
                                    >
                                        <ArrowLeft className="w-5 h-5 text-gray-700" />
                                    </button>
                                )}
                                <div>
                                    <h2 className="text-xl font-poppins font-bold text-gray-900">Réserver</h2>
                                    <p className="text-xs font-semibold text-[#2D75B6]">
                                        Étape {step}/3 — {step === 1 ? "Vos informations" : step === 2 ? "Choix des billets" : "Paiement"}
                                    </p>
                                </div>
                            </div>
                            <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                                <X className="w-6 h-6 text-gray-400" />
                            </button>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            {[1, 2, 3].map((s) => (
                                <div
                                    key={s}
                                    className={cn(
                                        "h-1.5 rounded-full transition-all",
                                        s <= step ? "bg-[#2D75B6]" : "bg-gray-100"
                                    )}
                                />
                            ))}
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-6 no-scrollbar">
                        {/* Step 1: User Info Form + Reception Channel */}
                        {step === 1 && (
                        <div className="space-y-5">
                            <div className="space-y-3">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-[#2D75B6]/10 flex items-center justify-center shrink-0">
                                        <User className="w-5 h-5 text-[#2D75B6]" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <h3 className="font-bold text-lg leading-tight text-[#1A2D42]">Vos informations</h3>
                                        <p className="text-xs text-gray-500">Tous les champs sont obligatoires</p>
                                    </div>
                                </div>

                                {/* Login option - only show if not logged in */}
                                {!user && (
                                    <button
                                        onClick={() => setShowAuthModal(true)}
                                        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-[#2D75B6]/20 bg-[#2D75B6]/5 hover:bg-[#2D75B6]/10 transition-colors text-left"
                                    >
                                        <span className="text-sm text-gray-600">Vous avez déjà un compte ?</span>
                                        <span className="flex items-center gap-1.5 text-sm font-bold text-[#2D75B6] whitespace-nowrap">
                                            <LogIn className="w-4 h-4" />
                                            Se connecter
                                        </span>
                                    </button>
                                )}
                            </div>

                            {/* Show if logged in */}
                            {user && (
                                <div className="flex items-center justify-between p-4 bg-green-50 border border-green-200 rounded-2xl">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center text-white font-bold">
                                            {/* @ts-ignore */}
                                            {(user.user_metadata?.first_name?.[0] || user.first_name?.[0] || user.email?.[0] || 'U').toUpperCase()}
                                        </div>
                                        <div>
                                            <p className="font-bold text-gray-900">
                                                {/* @ts-ignore */}
                                                {user.user_metadata?.first_name || user.first_name} {/* @ts-ignore */}
                                                {user.user_metadata?.last_name || user.last_name}
                                            </p>
                                            <p className="text-sm text-gray-500">{user.phone}</p>
                                        </div>
                                    </div>
                                    <span className="text-xs text-green-600 font-bold bg-green-100 px-3 py-1 rounded-full">
                                        Connecté
                                    </span>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <label className="text-[11px] font-bold text-[#8E9AAF] uppercase tracking-widest ml-1">
                                        PRÉNOM <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="Ex: Moussa"
                                        value={firstName}
                                        onChange={(e) => setFirstName(e.target.value)}
                                        className={cn(
                                            "w-full px-6 py-4 rounded-[1.25rem] bg-[#F8F9FA] border-2 focus:ring-2 focus:ring-[#2D75B6]/20 text-gray-900 placeholder:text-gray-300 transition-all font-medium text-sm",
                                            showErrors && !firstName.trim() ? "border-red-300" : "border-transparent"
                                        )}
                                    />
                                    {showErrors && !firstName.trim() && (
                                        <p className="text-red-500 text-xs ml-1">Prénom requis</p>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[11px] font-bold text-[#8E9AAF] uppercase tracking-widest ml-1">
                                        NOM <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="Ex: Diop"
                                        value={lastName}
                                        onChange={(e) => setLastName(e.target.value)}
                                        className={cn(
                                            "w-full px-6 py-4 rounded-[1.25rem] bg-[#F8F9FA] border-2 focus:ring-2 focus:ring-[#2D75B6]/20 text-gray-900 placeholder:text-gray-300 transition-all font-medium text-sm",
                                            showErrors && !lastName.trim() ? "border-red-300" : "border-transparent"
                                        )}
                                    />
                                    {showErrors && !lastName.trim() && (
                                        <p className="text-red-500 text-xs ml-1">Nom requis</p>
                                    )}
                                </div>
                            </div>

                            {receptionChannel === 'whatsapp' ? (
                                <div className="space-y-2">
                                    <label className="text-[11px] font-bold text-[#8E9AAF] uppercase tracking-widest ml-1">
                                        NUMÉRO WHATSAPP <span className="text-red-500">*</span>
                                    </label>
                                    <div className="flex gap-3">
                                        <div className="px-5 py-4 rounded-[1.25rem] bg-[#F8F9FA] flex items-center gap-2.5 font-bold text-gray-900 border border-gray-50/50">
                                            <div className="w-6 h-4 rounded-sm overflow-hidden flex shadow-sm">
                                                <div className="w-1/3 bg-[#00853F]" />
                                                <div className="w-1/3 bg-[#FDEF42]" />
                                                <div className="w-1/3 bg-[#E31B23]" />
                                            </div>
                                            <span className="text-sm">+221</span>
                                        </div>
                                        <input
                                            type="tel"
                                            placeholder="77 000 00 00"
                                            value={whatsapp}
                                            onChange={(e) => setWhatsapp(e.target.value)}
                                            className={cn(
                                                "flex-1 px-6 py-4 rounded-[1.25rem] bg-[#F8F9FA] border-2 focus:ring-2 focus:ring-[#2D75B6]/20 text-gray-900 placeholder:text-gray-300 transition-all font-medium tracking-wide text-sm",
                                                showErrors && whatsapp.length < 9 ? "border-red-300" : "border-transparent"
                                            )}
                                        />
                                    </div>
                                    {showErrors && whatsapp.length < 9 && (
                                        <p className="text-red-500 text-xs ml-1">Numéro WhatsApp invalide (9 chiffres minimum)</p>
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <label className="text-[11px] font-bold text-[#8E9AAF] uppercase tracking-widest ml-1">
                                        ADRESSE EMAIL <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="email"
                                        placeholder="votre@email.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className={cn(
                                            "w-full px-6 py-4 rounded-[1.25rem] bg-[#F8F9FA] border-2 focus:ring-2 focus:ring-[#2D75B6]/20 text-gray-900 placeholder:text-gray-300 transition-all font-medium text-sm",
                                            showErrors && (!email.trim() || !email.includes('@')) ? "border-red-300" : "border-transparent"
                                        )}
                                    />
                                    {showErrors && (!email.trim() || !email.includes('@')) && (
                                        <p className="text-red-500 text-xs ml-1">Adresse email invalide</p>
                                    )}
                                </div>
                            )}

                            {/* Reception Channel Selection */}
                            <div className="space-y-3 pt-2">
                                <h4 className="text-[11px] font-bold text-[#8E9AAF] uppercase tracking-widest ml-1">Canal de réception</h4>
                                <div className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setReceptionChannel('whatsapp')}
                                        className={cn(
                                            "flex items-center gap-2.5 p-3 rounded-2xl border-2 text-left transition-all",
                                            receptionChannel === 'whatsapp'
                                                ? "border-green-400 bg-green-50"
                                                : "border-gray-200 bg-white"
                                        )}
                                    >
                                        <MessageCircle className="w-5 h-5 text-green-500 flex-shrink-0" />
                                        <span className="font-bold text-gray-900 text-sm">WhatsApp</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setReceptionChannel('email')}
                                        className={cn(
                                            "flex items-center gap-2.5 p-3 rounded-2xl border-2 text-left transition-all",
                                            receptionChannel === 'email'
                                                ? "border-[#2D75B6] bg-[#2D75B6]/5"
                                                : "border-gray-200 bg-white"
                                        )}
                                    >
                                        <Mail className="w-5 h-5 text-[#2D75B6] flex-shrink-0" />
                                        <span className="font-bold text-gray-900 text-sm">Email</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                        )}

                        {/* Step 2: Ticket Selection */}
                        {step === 2 && (
                        <div className="space-y-5">
                            <div className="flex items-center gap-2.5 text-[#1A2D42]">
                                <div className="w-5 h-5 bg-[#2D75B6] rounded flex flex-col items-center justify-center gap-[3px]">
                                    <div className="w-2.5 h-[1.5px] bg-white rounded-full opacity-60" />
                                    <div className="w-2.5 h-[1.5px] bg-white rounded-full opacity-60" />
                                    <div className="w-2.5 h-[1.5px] bg-white rounded-full opacity-60" />
                                </div>
                                <h3 className="font-bold text-lg">{seatMap ? "Choisissez vos places" : "Billets"}</h3>
                            </div>
                        
                            {/* Message d'erreur si aucun billet sélectionné */}
                            {showErrors && totalTickets === 0 && (
                                <div className="flex items-center gap-2 text-red-500 text-sm bg-red-50 px-4 py-2 rounded-xl">
                                    <AlertCircle className="w-4 h-4" />
                                    <span>Veuillez sélectionner au moins un billet</span>
                                </div>
                            )}
                        
                            {seatMap ? (
                                <div className="space-y-4">
                                    <SeatMap
                                        seatMap={seatMap}
                                        zones={zonesInfo}
                                        taken={takenSeats}
                                        selected={selectedSeats}
                                        onToggle={toggleSeat}
                                    />
                                    {seatError && (
                                        <div className="flex items-center gap-2 text-red-500 text-sm bg-red-50 px-4 py-2 rounded-xl">
                                            <AlertCircle className="w-4 h-4 shrink-0" />
                                            <span>{seatError}</span>
                                        </div>
                                    )}
                                    {selectedSeats.length === 0 ? (
                                        <p className="text-center text-sm text-gray-500">
                                            Touchez une place libre pour la choisir (jusqu&apos;à {MAX_SEATS_PER_ORDER} places).
                                        </p>
                                    ) : (
                                        <div className="flex flex-wrap gap-2">
                                            {selectedSeats.map(id => {
                                                const zone = seatIndex?.get(id)?.zone || ""
                                                const info = zonesInfo[zone]
                                                return (
                                                    <button
                                                        key={id}
                                                        type="button"
                                                        onClick={() => setSelectedSeats(selectedSeats.filter(s => s !== id))}
                                                        className="inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-full bg-[#F0F9F4] border border-[#2D8F5E]/30 text-sm font-bold text-[#1A2D42]"
                                                        aria-label={`Retirer la place ${id}`}
                                                    >
                                                        {id}
                                                        {info && <span className="text-xs font-semibold text-gray-500">{info.label} · {formatPrice(info.price)}</span>}
                                                        <X className="w-3.5 h-3.5 text-gray-400" />
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            ) : (
                            <div className="space-y-4">
                                {seatTypes.map((type, index) => {
                                    const price = type.price || 0
                                    const quantity = ticketQuantities[type.key] || 0
                                    const zoneAvail = availability[type.key]
                                    const isAvailable = zoneAvail ? zoneAvail.available : true
                                    const remaining = zoneAvail?.remaining || 0
                                    const hasLimit = zoneAvail && zoneAvail.total > 0
                                    
                                    return (
                                        <div 
                                            key={type.key} 
                                            className={cn(
                                                "flex items-center justify-between p-5 rounded-[2rem] border",
                                                !isAvailable && "opacity-50 bg-gray-100 border-gray-200",
                                                isAvailable && index === 0 
                                                    ? "bg-[#F8FBFE] border-blue-50/30" 
                                                    : isAvailable && "bg-[#F8F9FA] border-gray-50"
                                            )}
                                        >
                                            <div className="space-y-0.5">
                                                <p className={cn("font-bold text-lg", !isAvailable && "text-gray-400")}>{type.label}</p>
                                                {!isAvailable ? (
                                                    <p className="text-red-500 font-bold text-sm">Non disponible</p>
                                                ) : (
                                                    <>
                                                        <p className="text-[#2D75B6] font-bold tracking-tight">{formatPrice(price)}</p>
                                                        {hasLimit && remaining <= 10 && remaining > 0 && (
                                                            <p className="text-orange-500 text-xs font-bold">Plus que {remaining} place{remaining > 1 ? 's' : ''} !</p>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                            <div className={cn(
                                                "flex items-center gap-5 bg-white rounded-full p-1.5 shadow-sm border border-gray-100/50",
                                                !isAvailable && "pointer-events-none"
                                            )}>
                                                <button
                                                    onClick={() => updateQuantity(type.key, -1)}
                                                    className={cn(
                                                        "w-11 h-11 rounded-full flex items-center justify-center transition-all",
                                                        quantity > 0 ? "text-gray-400 hover:bg-gray-50" : "text-gray-200"
                                                    )}
                                                >
                                                    <Minus className="w-6 h-6" />
                                                </button>
                                                <span className="w-4 text-center font-bold text-gray-900 text-lg">{quantity}</span>
                                                <button
                                                    onClick={() => updateQuantity(type.key, 1)}
                                                    disabled={hasLimit && quantity >= remaining}
                                                    className={cn(
                                                        "w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-90",
                                                        quantity > 0 
                                                            ? "bg-[#2D75B6] text-white shadow-lg shadow-blue-500/20" 
                                                            : "bg-gray-100 text-gray-400",
                                                        hasLimit && quantity >= remaining && "opacity-50 cursor-not-allowed"
                                                    )}
                                                >
                                                    <Plus className="w-6 h-6" />
                                                </button>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                            )}
                        </div>
                        )}

                        {/* Step 3: Payment Selection */}
                        {step === 3 && (
                        <div className="space-y-5">
                            <div className="flex items-center gap-2.5 text-[#1A2D42]">
                                <Smartphone className="w-5 h-5 text-[#2D75B6]" />
                                <h3 className="font-bold text-lg">Mode de paiement</h3>
                                <span className="text-[10px] text-red-500 font-bold uppercase tracking-wider">(obligatoire)</span>
                            </div>

                            {/* Message d'erreur si aucun mode de paiement sélectionné */}
                            {showErrors && !selectedPayment && (
                                <div className="flex items-center gap-2 text-red-500 text-sm bg-red-50 px-4 py-2 rounded-xl">
                                    <AlertCircle className="w-4 h-4" />
                                    <span>Veuillez sélectionner un mode de paiement</span>
                                </div>
                            )}

                            {seatMap && selectedSeats.length > 0 && (
                                <div className="rounded-2xl bg-[#F0F9F4] border border-[#2D8F5E]/20 px-4 py-3 text-sm text-[#1A2D42]">
                                    <p className="font-bold">Vos places : {selectedSeats.join(", ")}</p>
                                    <p className="text-xs text-gray-500 mt-0.5">Bloquées pendant {HOLD_MINUTES} minutes pour vous.</p>
                                </div>
                            )}

                            <div className="space-y-3">
                                {paymentMethods.map((method) => (
                                    <button
                                        key={method.id}
                                        onClick={() => setSelectedPayment(method.id)}
                                        className={cn(
                                            "w-full flex items-center justify-between p-4 rounded-[2.5rem] transition-all border-2",
                                            selectedPayment === method.id
                                                ? "border-[#2D8F5E] bg-[#F0F9F4]"
                                                : "border-gray-100 bg-white hover:border-gray-200"
                                        )}
                                    >
                                        <div className="flex items-center gap-4">
                                            <div className="w-14 h-14 rounded-2xl bg-white shadow-sm flex items-center justify-center p-2 border border-gray-50">
                                                <img src={method.logo} alt={method.name} className="w-full h-full object-contain" />
                                            </div>
                                            <span className="font-bold text-gray-900 text-lg">{method.name}</span>
                                        </div>
                                        {selectedPayment === method.id && (
                                            <div className="w-7 h-7 rounded-full bg-[#2D8F5E] flex items-center justify-center">
                                                <CheckCircle2 className="w-4 h-4 text-white" />
                                            </div>
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                        )}
                    </div>

                    {/* Footer / CTA */}
                    <div className="p-6 pt-4 bg-white border-t border-gray-100 space-y-4">
                        {step > 1 && (
                            <div className="flex items-center justify-between px-2">
                                <p className="text-[#8E9AAF] font-medium text-base">Total à payer</p>
                                <p className="text-2xl font-poppins font-bold text-[#1A2D42]">{formatPrice(total)}</p>
                            </div>
                        )}

                        <div className="space-y-3 pb-2">
                            {step < 3 ? (
                                <button
                                    onClick={async () => {
                                        if (isHolding) return
                                        if (step === 1) {
                                            if (!isStep1Valid()) {
                                                setShowErrors(true)
                                                return
                                            }
                                            setShowErrors(false)
                                            setStep(2)
                                        } else if (step === 2) {
                                            if (!isStep2Valid()) {
                                                setShowErrors(true)
                                                return
                                            }
                                            if (seatMap) {
                                                setIsHolding(true)
                                                const ok = await claimSeats("hold")
                                                setIsHolding(false)
                                                if (!ok) {
                                                    refreshSeats()
                                                    return
                                                }
                                            }
                                            setShowErrors(false)
                                            setStep(3)
                                        }
                                    }}
                                    className={cn(
                                        "w-full py-4 rounded-[1.5rem] font-bold text-lg flex items-center justify-center gap-3 transition-all active:scale-[0.98]",
                                        (step === 1 && !isStep1Valid()) || (step === 2 && !isStep2Valid())
                                            ? "bg-gray-100 text-gray-400"
                                            : "bg-[#2D75B6] text-white shadow-xl shadow-[#2D75B6]/25"
                                    )}
                                >
                                    {isHolding ? "Vérification des places..." : "Continuer"}
                                    <ArrowRight className="w-5 h-5" />
                                </button>
                            ) : (
                            <button
                                disabled={isSubmitting}
                                className={cn(
                                    "w-full py-4 rounded-[1.5rem] font-bold text-lg flex items-center justify-center gap-3 transition-all active:scale-[0.98]",
                                    !isValid() || isSubmitting
                                        ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                                        : "bg-[#2D75B6] text-white shadow-xl shadow-[#2D75B6]/25"
                                )}
                                onClick={async () => {
                                    if (!isValid()) {
                                        setShowErrors(true)
                                        return
                                    }
                                    setIsSubmitting(true)
                                    
                                    // Trouver le type de billet principal
                                    const mainType = Object.entries(quantities)
                                        .filter(([, qty]) => qty > 0)
                                        .sort(([,a], [,b]) => b - a)[0]

                                    // Plan de salle : on confirme les places avant de créer les billets
                                    if (seatMap) {
                                        const ok = await claimSeats("confirm")
                                        if (!ok) {
                                            setIsSubmitting(false)
                                            setStep(2)
                                            refreshSeats()
                                            return
                                        }
                                    }

                                    // Places choisies, regroupées par zone
                                    const seatsByZone: Record<string, string[]> = {}
                                    for (const id of selectedSeats) {
                                        const zone = seatIndex?.get(id)?.zone
                                        if (zone) (seatsByZone[zone] ||= []).push(id)
                                    }

                                    // Sauvegarder les infos de l'acheteur
                                    const buyerInfo = {
                                        firstName: firstName.trim(),
                                        lastName: lastName.trim(),
                                        whatsapp: receptionChannel === 'whatsapp' ? whatsapp.trim() : "",
                                        email: receptionChannel === 'email' ? email.trim() : "",
                                        receptionChannel
                                    }
                                    localStorage.setItem("booking_buyer_info", JSON.stringify(buyerInfo))

                                    // ── Sauvegarde immédiate dans Supabase avant la redirection ──
                                    try {
                                        const pricing = eventData?.pricing || {}
                                        const pricingLabels = eventData?.pricing_labels || {}
                                        const { data: { user: supaUser } } = await supabase.auth.getUser()
                                        const storedUser = typeof window !== "undefined"
                                            ? (() => { try { return JSON.parse(localStorage.getItem("user_session") || "{}") } catch { return {} } })()
                                            : {}

                                        for (const [catKey, qty] of Object.entries(quantities)) {
                                            if (qty <= 0) continue
                                            const unitPrice = pricing[catKey] || pricing[catKey.toLowerCase()] || 0
                                            const rawLabel = pricingLabels[catKey] || pricingLabels[catKey.toLowerCase()] || catKey.toUpperCase()
                                            const zoneLabel = rawLabel.trim()
                                            const zoneSanitized = zoneLabel.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g,"-").toUpperCase()

                                            for (let i = 0; i < qty; i++) {
                                                const chosenSeat = seatMap ? seatsByZone[catKey]?.[i] : undefined
                                                const qrCode = `JSP-${new Date().getFullYear()}-${Math.floor(Math.random() * 9000) + 1000}-${zoneSanitized}-${chosenSeat || i + 1}`
                                                const row = String.fromCharCode(65 + Math.floor(Math.random() * 10))
                                                const seat = String(Math.floor(Math.random() * 100) + 1)

                                                const { error: ticketError } = await supabase.from("tickets").insert({
                                                    user_id: supaUser?.id || storedUser?.id || null,
                                                    event_id: event.id,
                                                    zone: catKey,
                                                    quantity: 1,
                                                    total_price: unitPrice,
                                                    qr_code: qrCode,
                                                    status: "confirmed",
                                                    buyer_name: `${firstName.trim()} ${lastName.trim()}`,
                                                    buyer_phone: buyerInfo.whatsapp ? `+221${buyerInfo.whatsapp}` : (storedUser?.phone || null),
                                                    buyer_email: buyerInfo.email || supaUser?.email || storedUser?.email || null,
                                                    seat_number: chosenSeat || `${row}-${seat}`,
                                                    seat_type: zoneLabel
                                                })
                                                if (ticketError) console.error("Erreur création du billet:", ticketError.message)
                                            }
                                        }
                                    } catch (err) {
                                        console.error("Erreur sauvegarde ticket (pré-redirect):", err)
                                    }
                                    
                                    // Encoder toutes les catégories et quantités
                                    const categories = Object.entries(quantities)
                                        .filter(([, qty]) => qty > 0)
                                        .map(([catId, qty]) => `${catId}:${qty}`)
                                        .join(',')

                                    // Rediriger vers la page tickets pour affichage
                                    router.push(`/mon-compte/tickets?id=${event.id}&cats=${categories}&qty=${totalTickets}&cat=${mainType?.[0] || 'vip'}`)
                                }}
                            >
                                {isSubmitting ? "Traitement..." : "Confirmer et payer"}
                                <ArrowRight className="w-5 h-5" />
                            </button>
                            )}
                            <p className="text-center text-[11px] text-[#A6ADB9] font-bold uppercase tracking-[0.2em]">
                                PAIEMENT SÉCURISÉ VIA PAYDUNYA
                            </p>
                        </div>
                    </div>
                </motion.div>

                {/* Auth Modal */}
                <AuthModal
                    isOpen={showAuthModal}
                    onClose={() => setShowAuthModal(false)}
                    onSuccess={() => setShowAuthModal(false)}
                />
            </div>
        </AnimatePresence>
    )
}
