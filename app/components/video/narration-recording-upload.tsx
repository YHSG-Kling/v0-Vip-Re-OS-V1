"use client"

import { useState } from "react"

// Preflight strips the native file button, which left the input reading as plain text.
const FILE = "mt-1 block w-full file:mr-3 file:cursor-pointer file:rounded file:border file:bg-muted file:px-3 file:py-2"

/** "Use my own recording": the video speaks this audio and its script instead of a synthesized voice. */
export function NarrationRecordingUpload({ target, targetId }: { target: "listing_promo" | "newsletter"; targetId: string }) {
  const [audio, setAudio] = useState<File | null>(null)
  const [timings, setTimings] = useState<File | null>(null)
  const [script, setScript] = useState("")
  const [status, setStatus] = useState<string | null>(null)
  const save = async () => {
    if (!audio || !timings || !script.trim()) return setStatus("Add the recording, its word timings and the script.")
    setStatus("Saving...")
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
        reader.onerror = () => reject(new Error("The recording could not be read."))
        reader.readAsDataURL(audio)
      })
      const words = JSON.parse(await timings.text()).words
      const { uploadNarrationRecording } = await import("@/app/actions/twin-studio-upload")
      const r = await uploadNarrationRecording({ target, targetId, base64, mimeType: audio.type, script: script.trim(), words })
      setStatus(r.ok ? "Saved. The video uses your recording." : (r.error ?? "Not saved."))
    } catch (e) {
      setStatus(`Not saved: ${(e as Error).message}`)
    }
  }
  return (
    <details className="mt-1 text-sm">
      <summary className="cursor-pointer py-2 text-muted-foreground">Use my own recording</summary>
      <div className="mt-2 space-y-2">
        <label className="block">Recording <input type="file" className={FILE} accept="audio/*" onChange={(e) => setAudio(e.target.files?.[0] ?? null)} /></label>
        <label className="block">Word timings (.json) <input type="file" className={FILE} accept="application/json,.json" onChange={(e) => setTimings(e.target.files?.[0] ?? null)} /></label>
        <label className="block">Script<textarea className="mt-1 block w-full rounded border bg-background p-2" rows={3} value={script} onChange={(e) => setScript(e.target.value)} /></label>
        <button type="button" className="rounded border px-3 py-1" onClick={save}>Save recording</button>
        {status && <p role="status">{status}</p>}
      </div>
    </details>
  )
}
