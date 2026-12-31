/** A reel that cannot be shown: unknown, unpublished, or its brokerage disclosures could not be built (LV-COMMS). */
export default function ReelNotFound() {
  return (
    <main className="mx-auto max-w-md px-6 py-24 text-center">
      <h1 className="text-xl font-semibold">This video is not available</h1>
      <p className="mt-2 text-sm text-muted-foreground">Ask the person who sent you the link for a current one.</p>
    </main>
  )
}
