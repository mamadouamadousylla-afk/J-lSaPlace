"use client"

// Plan de salle interactif en Three.js. Tout est généré depuis le JSON de l'événement (seat_map) :
// arène de lutte (gradins ovales), concert (scène + fosse) ou salle (théâtre / cinéma).
import { useEffect, useMemo, useRef, useState } from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { Box, Crosshair, Minus, Plus } from "lucide-react"
import { cn, formatPrice } from "@/lib/utils"
import { ZONE_COLORS, type SeatInfo, type SeatMapDef } from "@/lib/seatmap"
import { buildVenue, type VenueSeat } from "@/lib/venues"
import SeatMap, { type SeatMapZoneInfo } from "./SeatMap"

interface Props {
    seatMap: SeatMapDef
    zones: Record<string, SeatMapZoneInfo>
    taken?: Set<string>
    selected?: string[]
    onToggle?: (seat: SeatInfo) => void
    readOnly?: boolean
}

const TAKEN_COLOR = new THREE.Color("#3b4252")
const SELECTED_COLOR = new THREE.Color("#ffffff")
const R = 0.45 // rayon d'un siège

function textTexture(text: string, color: string, pill?: boolean) {
    const c = document.createElement("canvas")
    c.width = 512
    c.height = 128
    const g = c.getContext("2d")!
    g.font = "bold 72px system-ui, sans-serif"
    g.textAlign = "center"
    g.textBaseline = "middle"
    if (pill) {
        g.fillStyle = "rgba(8,12,24,0.82)"
        g.beginPath()
        g.roundRect(150, 14, 212, 100, 40)
        g.fill()
    }
    g.fillStyle = color
    g.fillText(text, 256, 68)
    const t = new THREE.CanvasTexture(c)
    t.anisotropy = 4
    return t
}

export default function VenueMap3D(props: Props) {
    const { seatMap, zones, taken, selected = [], onToggle, readOnly } = props
    const hostRef = useRef<HTMLDivElement>(null)
    const venue = useMemo(() => buildVenue(seatMap), [seatMap])
    const [failed, setFailed] = useState(false)
    const [tilt, setTilt] = useState(false)
    const [activeZone, setActiveZone] = useState<string | null>(null)
    const [info, setInfo] = useState<VenueSeat | null>(null)

    // Valeurs courantes lues par les écouteurs Three.js (évite de reconstruire la scène)
    const live = useRef({ taken, selected, onToggle, readOnly, activeZone, zones })
    live.current = { taken, selected, onToggle, readOnly, activeZone, zones }
    const api = useRef<{ recolor: () => void; zoomBy: (f: number) => void; reset: () => void; focusZone: (z: string | null) => void; setTilt: (t: boolean) => void } | null>(null)

    useEffect(() => {
        const host = hostRef.current
        if (!host) return
        let renderer: THREE.WebGLRenderer
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
        } catch {
            setFailed(true)
            return
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        host.appendChild(renderer.domElement)
        renderer.domElement.style.touchAction = "none"
        renderer.domElement.style.display = "block"

        const scene = new THREE.Scene()
        const { bounds } = venue
        const bw = bounds.maxX - bounds.minX + 4
        const bh = bounds.maxY - bounds.minY + 4
        const cx = (bounds.minX + bounds.maxX) / 2
        const cz = (bounds.minY + bounds.maxY) / 2
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
        camera.up.set(0, 0, -1)
        const controls = new OrbitControls(camera, renderer.domElement)
        controls.enableRotate = false
        controls.enableDamping = true
        controls.screenSpacePanning = true
        controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
        controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }

        let fit = 1
        const place = (polar: number) => {
            const d = 200
            camera.position.set(controls.target.x, Math.cos(polar) * d, controls.target.z + Math.sin(polar) * d)
            camera.lookAt(controls.target)
        }
        controls.target.set(cx, 0, cz)
        place(0)

        // ── Décor (arène, scène, labels)
        const disposables: { dispose: () => void }[] = []
        const track = <T extends { dispose: () => void }>(o: T) => (disposables.push(o), o)
        const labels: THREE.Mesh[] = []
        for (const d of venue.decor) {
            let mesh: THREE.Mesh
            if (d.type === "label") {
                const tex = track(textTexture(d.text || "", d.textColor || "#cbd5e1"))
                const size = d.size || 2
                mesh = new THREE.Mesh(
                    track(new THREE.PlaneGeometry(size * 4, size)),
                    track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })),
                )
            } else {
                const geo = d.type === "rect" ? new THREE.PlaneGeometry(d.w, d.h) : new THREE.CircleGeometry(0.5, 64)
                mesh = new THREE.Mesh(
                    track(geo),
                    track(new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: d.opacity ?? 1, depthWrite: false })),
                )
                if (d.type === "ellipse") mesh.scale.set(d.w, d.h, 1)
                if (d.text) {
                    const t = new THREE.Mesh(
                        track(new THREE.PlaneGeometry((d.size || 2) * 4, d.size || 2)),
                        track(new THREE.MeshBasicMaterial({ map: track(textTexture(d.text, d.textColor || "#e2e8f0")), transparent: true, depthWrite: false })),
                    )
                    t.rotation.x = -Math.PI / 2
                    t.position.set(d.x, 0.02, d.y)
                    scene.add(t)
                }
            }
            if (d.type !== "label") mesh.rotation.x = -Math.PI / 2
            else mesh.rotation.x = -Math.PI / 2
            mesh.position.set(d.x, d.type === "label" ? 0.03 : -0.02, d.y)
            scene.add(mesh)
        }

        // ── Numéros de section (visibles seulement en vue d'ensemble)
        for (const s of venue.sections) {
            const m = new THREE.Mesh(
                track(new THREE.PlaneGeometry(6, 1.5)),
                track(new THREE.MeshBasicMaterial({ map: track(textTexture(s.id, "#ffffff", true)), transparent: true, depthWrite: false })),
            )
            m.rotation.x = -Math.PI / 2
            m.position.set(s.x, 0.3, s.y)
            scene.add(m)
            labels.push(m)
        }

        // ── Sièges
        const geo = track(new THREE.CircleGeometry(R, 14))
        geo.rotateX(-Math.PI / 2)
        const mat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }))
        const mesh = new THREE.InstancedMesh(geo, mat, venue.seats.length)
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(venue.seats.length * 3), 3)
        scene.add(mesh)
        const zoneIdx = new Map(seatMap.zones.map((z, i) => [z.key, i]))
        const m4 = new THREE.Matrix4()
        const col = new THREE.Color()
        const indexById = new Map<string, number>()
        venue.seats.forEach((s, i) => indexById.set(s.id, i))
        // grille de recherche pour le clic
        const CELL = 2
        const grid = new Map<string, number[]>()
        venue.seats.forEach((s, i) => {
            const k = `${Math.floor(s.x / CELL)},${Math.floor(s.y / CELL)}`
            const a = grid.get(k)
            if (a) a.push(i)
            else grid.set(k, [i])
        })

        const recolor = () => {
            const { taken, selected, activeZone } = live.current
            const sel = new Set(selected)
            venue.seats.forEach((s, i) => {
                const isSel = sel.has(s.id)
                if (isSel) col.copy(SELECTED_COLOR)
                else if (taken?.has(s.id)) col.copy(TAKEN_COLOR)
                else {
                    col.set(ZONE_COLORS[(zoneIdx.get(s.zone) ?? 0) % ZONE_COLORS.length])
                    if (activeZone && activeZone !== s.zone) col.multiplyScalar(0.3)
                }
                mesh.setColorAt(i, col)
                const k = isSel ? 1.45 : 1
                m4.makeScale(k, 1, k).setPosition(s.x, isSel ? 0.1 : 0.04, s.y)
                mesh.setMatrixAt(i, m4)
            })
            mesh.instanceColor!.needsUpdate = true
            mesh.instanceMatrix.needsUpdate = true
        }
        recolor()

        // ── Taille / zoom
        const resize = () => {
            const w = host.clientWidth
            const h = host.clientHeight
            renderer.setSize(w, h)
            camera.left = -w / 2
            camera.right = w / 2
            camera.top = h / 2
            camera.bottom = -h / 2
            const prevFit = fit
            fit = Math.min(w / bw, h / bh)
            camera.zoom = prevFit === 1 ? fit : (camera.zoom / prevFit) * fit
            controls.minZoom = fit * 0.7
            controls.maxZoom = fit * 18
            camera.updateProjectionMatrix()
        }
        resize()
        const ro = new ResizeObserver(resize)
        ro.observe(host)

        const updateLabels = () => {
            const show = camera.zoom < fit * 3
            labels.forEach((l) => (l.visible = show))
        }

        let anim: { t: number; fromZoom: number; toZoom: number; from: THREE.Vector3; to: THREE.Vector3 } | null = null
        const flyTo = (x: number, z: number, zoom: number) => {
            anim = { t: 0, fromZoom: camera.zoom, toZoom: Math.max(controls.minZoom, Math.min(controls.maxZoom, zoom)), from: controls.target.clone(), to: new THREE.Vector3(x, 0, z) }
        }
        let polar = 0
        let tiltTarget = 0
        api.current = {
            recolor,
            zoomBy: (f) => flyTo(controls.target.x, controls.target.z, camera.zoom * f),
            reset: () => flyTo(cx, cz, fit),
            focusZone: (z) => {
                const list = venue.seats.filter((s) => !z || s.zone === z)
                if (!list.length) return
                let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
                for (const s of list) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y) }
                const w = x1 - x0 + 6, h = y1 - y0 + 6
                flyTo((x0 + x1) / 2, (y0 + y1) / 2, z ? Math.min(host.clientWidth / w, host.clientHeight / h) : fit)
            },
            setTilt: (t) => {
                tiltTarget = t ? 0.95 : 0
                controls.enableRotate = t
            },
        }

        // ── Clic / tap
        const ray = new THREE.Raycaster()
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
        const hit = new THREE.Vector3()
        const pick = (ev: PointerEvent) => {
            const r = renderer.domElement.getBoundingClientRect()
            const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
            ray.setFromCamera(ndc, camera)
            if (!ray.ray.intersectPlane(plane, hit)) return null
            const gx = Math.floor(hit.x / CELL)
            const gy = Math.floor(hit.z / CELL)
            let best = -1
            let bd = (R * 1.5) ** 2
            for (let i = gx - 1; i <= gx + 1; i++)
                for (let j = gy - 1; j <= gy + 1; j++)
                    for (const idx of grid.get(`${i},${j}`) || []) {
                        const s = venue.seats[idx]
                        const d = (s.x - hit.x) ** 2 + (s.y - hit.z) ** 2
                        if (d < bd) { bd = d; best = idx }
                    }
            return best < 0 ? null : { idx: best, point: hit.clone() }
        }
        let down: { x: number; y: number } | null = null
        const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
        const onUp = (e: PointerEvent) => {
            if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return
            down = null
            const p = pick(e)
            if (!p) return
            const s = venue.seats[p.idx]
            setInfo(s)
            // Plan encore trop petit pour viser : le premier tap rapproche
            if (camera.zoom < fit * 2.2) {
                flyTo(p.point.x, p.point.z, fit * 3.2)
                return
            }
            const { taken, readOnly, onToggle } = live.current
            if (readOnly || taken?.has(s.id)) return
            onToggle?.(s)
        }
        renderer.domElement.addEventListener("pointerdown", onDown)
        renderer.domElement.addEventListener("pointerup", onUp)

        let raf = 0
        const loop = () => {
            raf = requestAnimationFrame(loop)
            if (anim) {
                anim.t = Math.min(1, anim.t + 0.08)
                const k = 1 - (1 - anim.t) ** 3
                camera.zoom = anim.fromZoom + (anim.toZoom - anim.fromZoom) * k
                controls.target.lerpVectors(anim.from, anim.to, k)
                camera.updateProjectionMatrix()
                place(polar)
                if (anim.t >= 1) anim = null
            }
            if (Math.abs(polar - tiltTarget) > 0.005) {
                polar += (tiltTarget - polar) * 0.12
                place(polar)
            }
            controls.update()
            updateLabels()
            renderer.render(scene, camera)
        }
        loop()

        return () => {
            cancelAnimationFrame(raf)
            ro.disconnect()
            renderer.domElement.removeEventListener("pointerdown", onDown)
            renderer.domElement.removeEventListener("pointerup", onUp)
            controls.dispose()
            mesh.dispose()
            disposables.forEach((d) => d.dispose())
            renderer.dispose()
            renderer.domElement.remove()
            api.current = null
        }
    }, [venue, seatMap])

    useEffect(() => { api.current?.recolor() }, [taken, selected, activeZone, venue])
    useEffect(() => { api.current?.setTilt(tilt) }, [tilt])

    if (failed) return <SeatMap {...props} />

    const infoZone = info ? zones[info.zone] : null
    const infoState = info ? (taken?.has(info.id) ? "Occupée" : selected.includes(info.id) ? "Sélectionnée" : "Libre") : ""

    return (
        <div className="space-y-3">
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
                {seatMap.zones.map((z, i) => {
                    const on = activeZone === z.key
                    return (
                        <button
                            key={z.key}
                            type="button"
                            onClick={() => { const n = on ? null : z.key; setActiveZone(n); api.current?.focusZone(n) }}
                            className={cn("shrink-0 flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                                on ? "bg-white text-black border-white" : "border-white/15 text-white/80 bg-white/5")}
                        >
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: ZONE_COLORS[i % ZONE_COLORS.length] }} />
                            {zones[z.key]?.label || z.key}
                            {zones[z.key] && <span className="opacity-70">{formatPrice(zones[z.key].price)}</span>}
                        </button>
                    )
                })}
            </div>

            <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#0a0e1a]" style={{ height: "min(62vh, 460px)" }}>
                <div ref={hostRef} className="absolute inset-0" />
                <div className="absolute right-2 top-2 flex flex-col gap-1.5">
                    {[
                        { k: "in", icon: <Plus className="h-4 w-4" />, fn: () => api.current?.zoomBy(1.6), label: "Zoom avant" },
                        { k: "out", icon: <Minus className="h-4 w-4" />, fn: () => api.current?.zoomBy(1 / 1.6), label: "Zoom arrière" },
                        { k: "reset", icon: <Crosshair className="h-4 w-4" />, fn: () => { setActiveZone(null); api.current?.reset() }, label: "Recentrer" },
                        { k: "3d", icon: <Box className="h-4 w-4" />, fn: () => setTilt((t) => !t), label: "Vue 3D" },
                    ].map((b) => (
                        <button key={b.k} type="button" aria-label={b.label} onClick={b.fn}
                            className={cn("h-9 w-9 grid place-items-center rounded-full border border-white/15 backdrop-blur text-white",
                                b.k === "3d" && tilt ? "bg-white/30" : "bg-black/50")}>
                            {b.icon}
                        </button>
                    ))}
                </div>
                <p className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-white/50">
                    Touchez pour zoomer, puis choisissez votre place
                </p>
            </div>

            {info && (
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80">
                    <span>Section {info.section} · Rangée {info.row} · Place {info.number}{infoZone ? ` · ${infoZone.label}` : ""}</span>
                    <span className="font-semibold">{infoState}{infoZone ? ` · ${formatPrice(infoZone.price)}` : ""}</span>
                </div>
            )}
        </div>
    )
}
