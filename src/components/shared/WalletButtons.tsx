"use client"

import { useEffect, useState } from "react"
import { Wallet } from "lucide-react"

interface WalletButtonsProps {
    code: string // qr_code du billet
}

/**
 * Boutons « Ajouter à Apple Wallet / Google Wallet ».
 * Masqués tant que le portefeuille n'est pas configuré côté serveur (option).
 */
export default function WalletButtons({ code }: WalletButtonsProps) {
    const [status, setStatus] = useState<{ apple: boolean; google: boolean } | null>(null)
    const [platform, setPlatform] = useState<"ios" | "android" | "other">("other")

    useEffect(() => {
        let cancelled = false
        const detect = () => {
            const ua = navigator.userAgent || ""
            const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
            setPlatform(isIOS ? "ios" : /Android/i.test(ua) ? "android" : "other")
        }
        fetch("/api/wallet/status")
            .then((r) => r.json())
            .then((s) => { if (!cancelled) { detect(); setStatus(s) } })
            .catch(() => { if (!cancelled) setStatus({ apple: false, google: false }) })
        return () => { cancelled = true }
    }, [])

    if (!status || !code) return null

    const showApple = status.apple && platform !== "android"
    const showGoogle = status.google && platform !== "ios"
    if (!showApple && !showGoogle) return null

    const q = encodeURIComponent(code)

    return (
        <div className="mt-3 space-y-2">
            {showApple && (
                <a
                    href={`/api/wallet/apple?code=${q}`}
                    className="flex items-center justify-center gap-2 w-full py-3.5 rounded-2xl bg-black text-white font-bold text-sm active:scale-[0.98] transition-transform"
                >
                    <Wallet className="w-5 h-5" />
                    Ajouter à Apple Wallet
                </a>
            )}
            {showGoogle && (
                <a
                    href={`/api/wallet/google?code=${q}`}
                    className="flex items-center justify-center gap-2 w-full py-3.5 rounded-2xl bg-white text-[#1A2D42] border border-gray-200 font-bold text-sm active:scale-[0.98] transition-transform"
                >
                    <Wallet className="w-5 h-5" />
                    Ajouter à Google Wallet
                </a>
            )}
        </div>
    )
}
